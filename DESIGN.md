# Kaggle Kernel Clone — Design

A self-hosted notebook execution platform. Each notebook gets its own isolated Python kernel running in a Kubernetes pod. Notebooks are real `.ipynb` files — cells, outputs, execution counts, state persistence across cells.

---

## How It Works (End to End)

```
Browser
  └── HTTP/WS ──► UI Pod (FastAPI + React)
                       └── spawns ──► Worker Pod (Jupyter Kernel)
                                          └── reads/writes ──► Persistent Volume
```

A notebook exists independently of a session. Opening a notebook does **not** start a kernel — the user explicitly starts a session, which spawns a Worker Pod. When they stop the session, the pod is killed and the notebook is saved. This keeps compute off until it's actually needed.

Cell execution goes from browser → FastAPI → Worker via WebSocket → kernel output streams back in real time.

---

## Pod 1: UI Pod

Runs two things: the React frontend and the FastAPI backend. Single deployment.

### Inner Architecture

```
UI Pod
├── React App (static, served by FastAPI or nginx sidecar)
│     ├── NotebookTopBar         — fixed bar at the top of every notebook (see below)
│     ├── NotebookEditor         — renders cells below the top bar
│     └── Cell                   — code input (CodeMirror) + output panel
│
└── FastAPI App
      ├── NotebookRouter         — CRUD for notebooks
      ├── SessionRouter          — start/stop/status session (controls pod lifecycle)
      ├── ExecutionRouter        — run cell, interrupt, restart (requires active session)
      ├── PodRouter              — internal: spawn/kill worker pods via Kubernetes API
      └── Orchestrator           — tracks notebook_id → { pod_name, status } (in-memory dict)
```

### NotebookTopBar

Fixed bar pinned to the top of the notebook page — always visible while scrolling through cells. Modelled after Kaggle's top toolbar.

```
┌─────────────────────────────────────────────────────────────────────────┐
│  notebook-name.ipynb          [● idle]   [▶ Run All]  [■ Stop Session]  │
└─────────────────────────────────────────────────────────────────────────┘
```

| State | Button shown | Status badge |
|-------|-------------|--------------|
| No session | `▶ Start Session` | ○ No Session (grey) |
| Starting | spinner, disabled | ◌ Starting… (yellow) |
| Idle (ready) | `▶ Run All`  +  `■ Stop Session` | ● Idle (green) |
| Busy (cell running) | `⬛ Interrupt`  +  `■ Stop Session` | ● Busy (orange) |
| Stopping | spinner, disabled | ◌ Stopping… (yellow) |

**Behaviour rules:**
- `Start Session` → calls `POST /api/notebooks/{id}/session`, button becomes a spinner until status is `idle`
- `Stop Session` → calls `DELETE /api/notebooks/{id}/session`, auto-saves first, then kills pod
- `Run All` → calls `POST /api/notebooks/{id}/run-all`, button swaps to `Interrupt` while busy
- `Interrupt` → calls `POST /api/notebooks/{id}/interrupt`, stops the running cell, status returns to `idle`
- While `Starting` or `Stopping`, all buttons are disabled to prevent double-actions

---

### REST APIs

**Notebook CRUD** — works whether or not a session is active

| Method | Path | What it does |
|--------|------|--------------|
| `GET` | `/api/notebooks` | List all notebooks with their session status |
| `POST` | `/api/notebooks` | Create new notebook (no pod spawned yet) |
| `GET` | `/api/notebooks/{id}` | Load notebook (cells + outputs) |
| `PUT` | `/api/notebooks/{id}` | Save notebook |
| `DELETE` | `/api/notebooks/{id}` | Delete notebook (stops session first if active) |

**Session Management** — controls the Worker Pod lifecycle

| Method | Path | What it does |
|--------|------|--------------|
| `POST` | `/api/notebooks/{id}/session` | **Start session** — spawns Worker Pod, returns session info |
| `DELETE` | `/api/notebooks/{id}/session` | **Stop session** — saves notebook, kills Worker Pod |
| `GET` | `/api/notebooks/{id}/session` | Get session status: `starting / idle / busy / stopped` |

**Execution** — requires an active session

| Method | Path | What it does |
|--------|------|--------------|
| `POST` | `/api/notebooks/{id}/run` | Run a single cell (body: `{cell_id, source}`) |
| `POST` | `/api/notebooks/{id}/run-all` | Run all cells in order |
| `POST` | `/api/notebooks/{id}/interrupt` | Interrupt running cell |
| `POST` | `/api/notebooks/{id}/restart` | Restart kernel (clears all variables, session stays alive) |

If you call `/run` or `/run-all` with no active session, the API returns `409 Conflict` with `{ "error": "no_active_session" }` — the frontend shows a "Start Session" prompt.

### WebSocket API

```
WS /ws/notebooks/{id}/execution
```

Client sends:
```json
{ "type": "execute", "cell_id": "abc123", "source": "print('hello')" }
```

Server streams back (one message per output event):
```json
{ "type": "stream",      "cell_id": "abc123", "name": "stdout", "text": "hello\n" }
{ "type": "execute_result", "cell_id": "abc123", "data": {"text/plain": "42"} }
{ "type": "error",       "cell_id": "abc123", "ename": "ZeroDivisionError", "traceback": [...] }
{ "type": "status",      "cell_id": "abc123", "execution_state": "idle" }
```

This mirrors the Jupyter message protocol so the frontend knows when a cell is done.

The WebSocket connection is only valid while a session is active. If the session is stopped mid-execution, the server sends:
```json
{ "type": "session_stopped", "cell_id": "abc123" }
```
and closes the connection.

---

## Pod 2: Worker Pod

One pod per notebook. Runs the Python kernel and exposes a small HTTP + WebSocket API. The UI Pod talks to this — the browser never talks to Worker Pods directly.

### Inner Architecture

```
Worker Pod
├── Kernel Manager (ipykernel)
│     ├── Maintains Python state across all cell executions
│     ├── Captures stdout / stderr / rich output (plots, DataFrames)
│     └── Tracks execution count per cell
│
└── Worker API (FastAPI, internal only)
      ├── /execute       — run a cell source string, stream output back
      ├── /interrupt     — send SIGINT to kernel
      ├── /restart       — kill + restart kernel process
      └── /status        — returns idle / busy / starting
```

### Internal API (UI Pod → Worker Pod only)

| Method | Path | What it does |
|--------|------|--------------|
| `POST` | `/execute` | Run cell source, streams output via chunked response |
| `POST` | `/interrupt` | Interrupt current execution |
| `POST` | `/restart` | Restart kernel, clears all variables |
| `GET` | `/status` | Returns kernel state |

### Kernel State

The kernel is a persistent Python process. Variables, imports, and functions defined in cell 1 are available in cell 2. This is what makes it a real notebook, not just a script runner.

```
cell 1: import pandas as pd; df = pd.read_csv("data.csv")
cell 2: df.head()   ← df is still in memory ✓
```

---

## Database

**SQLite** — stored as a single file on the Persistent Volume at `/data/metadata.db`.

No extra pod, no extra Helm chart. The UI Pod connects via SQLAlchemy. Covers everything needed for the prototype since there's only one UI Pod instance writing to it.

### Schema

```sql
-- notebook catalog (name, timestamps)
CREATE TABLE notebooks (
    id          TEXT PRIMARY KEY,       -- uuid
    name        TEXT NOT NULL,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- persists session state so it survives UI Pod restarts
CREATE TABLE sessions (
    notebook_id  TEXT PRIMARY KEY REFERENCES notebooks(id) ON DELETE CASCADE,
    pod_name     TEXT NOT NULL,
    status       TEXT NOT NULL,         -- starting | idle | busy | stopped
    started_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### What lives where

| Data | Where |
|------|-------|
| Notebook name, created/updated timestamps | SQLite `notebooks` table |
| Active session pod name + status | SQLite `sessions` table |
| Cell source, outputs, execution counts | `.ipynb` file on Persistent Volume |
| Uploaded files / datasets | `/data/files/` on Persistent Volume |

### Upgrade path

When the UI Pod needs to scale to multiple replicas (SQLite can't handle concurrent writers), swap to **PostgreSQL** — add a Postgres pod to the Helm chart and change the SQLAlchemy connection string. Schema stays identical.

---

## Persistent Volume

Shared storage mounted into both the UI Pod and all Worker Pods.

### Directory Layout

```
/data/
├── metadata.db                          ← SQLite database
├── notebooks/
│   ├── {notebook_id}.ipynb              ← standard Jupyter notebook format
│   └── ...
└── files/
    └── (uploaded datasets, etc.)
```

### Notebook File Format (`.ipynb`)

Standard Jupyter format — no custom format. This means notebooks are portable.

```json
{
  "nbformat": 4,
  "cells": [
    {
      "cell_type": "code",
      "source": "print('hello')",
      "execution_count": 1,
      "outputs": [
        { "output_type": "stream", "name": "stdout", "text": "hello\n" }
      ]
    },
    {
      "cell_type": "markdown",
      "source": "## My Analysis",
      "outputs": []
    }
  ],
  "metadata": {
    "kernelspec": { "name": "python3" }
  }
}
```

---

## Helm Design

```
helm/
└── kaggle-kernel/
    ├── Chart.yaml
    ├── values.yaml
    └── templates/
        ├── ui-pod/
        │   ├── deployment.yaml
        │   ├── service.yaml
        │   └── ingress.yaml
        ├── worker-pod/
        │   └── pod-template.yaml     ← used by Orchestrator to spawn pods dynamically
        ├── storage/
        │   ├── pvc.yaml
        │   └── storageclass.yaml
        └── rbac/
            ├── serviceaccount.yaml
            └── role.yaml             ← allows UI Pod to create/delete pods
```

### `values.yaml` (key fields)

```yaml
uiPod:
  image: kaggle-kernel/ui:latest
  replicas: 1
  port: 8000

workerPod:
  image: kaggle-kernel/worker:latest
  resources:
    requests:
      cpu: "500m"
      memory: "512Mi"
    limits:
      cpu: "2"
      memory: "2Gi"
  preinstalledLibs:    # baked into the worker image
    - numpy
    - pandas
    - matplotlib
    - scikit-learn

storage:
  size: 10Gi
  storageClass: standard

ingress:
  enabled: true
  host: notebook.local
```

### RBAC

The UI Pod needs permission to create and delete pods (for spawning workers). The Helm chart creates a `ServiceAccount` + `Role` scoped to the same namespace.

```yaml
# role.yaml
rules:
  - apiGroups: [""]
    resources: ["pods"]
    verbs: ["create", "delete", "get", "list", "watch"]
```

---

## Execution Flow (Full Detail)

```
1. User creates a notebook
   → POST /api/notebooks
   → Creates empty .ipynb on Persistent Volume
   → No pod spawned yet — notebook is just a file

2. User clicks "Start Session"
   → POST /api/notebooks/{id}/session
   → Orchestrator spawns Worker Pod via Kubernetes API
   → Orchestrator stores { notebook_id: { pod_name, status: "starting" } }
   → Worker Pod boots, kernel initializes → status becomes "idle"
   → SessionBar turns green: "Session Active"

3. User types code in a cell, clicks Run
   → If no active session → frontend shows "Start a session to run cells"
   → If session active:
      Browser opens WS /ws/notebooks/{id}/execution
      Browser sends { type: "execute", cell_id, source }
      FastAPI looks up pod for this notebook_id
      FastAPI forwards to Worker Pod POST /execute
      Worker runs source through ipykernel
      Output streams back: stdout, result, errors
      FastAPI forwards each event over WebSocket to browser
      Browser renders output under the cell, updates execution count

4. User saves notebook
   → PUT /api/notebooks/{id}
   → Saves current cells + outputs to .ipynb on Persistent Volume

5. User clicks "Stop Session"
   → DELETE /api/notebooks/{id}/session
   → FastAPI auto-saves notebook to Persistent Volume
   → Orchestrator kills Worker Pod
   → All kernel state (variables) is gone
   → SessionBar turns grey: "No Session"
   → Cells and outputs remain visible (from the saved file)
```

---

## What Is NOT in Scope (Prototype)

- Auth / login
- Multiple users
- File upload UI
- Resource quotas per notebook
- Pod autoscaling
