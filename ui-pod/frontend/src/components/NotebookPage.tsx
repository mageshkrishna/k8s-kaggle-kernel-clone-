import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api, openExecutionSocket } from "../api";
import type { NotebookDetail, NotebookContent, NotebookCell, SessionStatus, WsMessage } from "../types";
import type { StreamOutput, ExecuteResultOutput, DisplayDataOutput, ErrorOutput } from "../types";
import NotebookTopBar from "./NotebookTopBar";
import NotebookEditor from "./NotebookEditor";
import { v4 as uuidv4 } from "uuid";

export default function NotebookPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<NotebookDetail | null>(null);
  const [notebook, setNotebook] = useState<NotebookContent | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>(null);
  const [runningCellId, setRunningCellId] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cellFlash, setCellFlash] = useState<{ cellId: string; message: string } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingCells = useRef<NotebookCell[]>([]);
  const notebookRef = useRef<NotebookContent | null>(null);

  useEffect(() => { notebookRef.current = notebook; }, [notebook]);

  // ── Load ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    api.getNotebook(id).then((d) => {
      setDetail(d);
      const cells = d.notebook.cells.map((c: NotebookCell) => ({
        ...c,
        id: (c as any).id ?? uuidv4(),
        source: Array.isArray(c.source) ? (c.source as string[]).join("") : c.source,
        outputs: c.outputs ?? [],
      }));
      setNotebook({ ...d.notebook, cells });
      setSessionStatus(d.session_status);
      setSaved(true);
    }).catch((e) => setError(String(e)));
  }, [id]);

  // ── Poll session status while starting ──────────────────────────────────
  useEffect(() => {
    if (sessionStatus !== "starting") return;
    const t = setInterval(async () => {
      try {
        const s = await api.getSession(id!);
        setSessionStatus(s.status as SessionStatus);
        if (s.status !== "starting") clearInterval(t);
      } catch { clearInterval(t); }
    }, 2000);
    return () => clearInterval(t);
  }, [sessionStatus, id]);

  // ── WebSocket lifecycle ─────────────────────────────────────────────────
  useEffect(() => {
    if (sessionStatus !== "idle" && sessionStatus !== "busy") {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }
    if (wsRef.current) return;
    const ws = openExecutionSocket(id!);
    wsRef.current = ws;
    ws.onmessage = (ev) => handleWsMessage(JSON.parse(ev.data));
    ws.onerror = () => setError("WebSocket connection error");
    ws.onclose = () => { wsRef.current = null; };
  }, [sessionStatus, id]);

  // ── Save ────────────────────────────────────────────────────────────────
  const saveNotebook = useCallback(async (nb?: NotebookContent) => {
    const toSave = nb ?? notebookRef.current;
    if (!toSave || !id) return;
    try {
      await api.saveNotebook(id, toSave);
      setSaved(true);
    } catch (e) {
      console.error("Save failed:", e);
    }
  }, [id]);

  // ── WS message handler ──────────────────────────────────────────────────
  const handleWsMessage = useCallback((msg: WsMessage) => {
    if (msg.type === "session_stopped") {
      setSessionStatus("stopped");
      setRunningCellId(null);
      return;
    }
    if (!("cell_id" in msg)) return;
    const cellId = msg.cell_id;

    setNotebook((prev) => {
      if (!prev) return prev;
      const cells = prev.cells.map((c) => {
        if (c.id !== cellId) return c;

        if (msg.type === "stream") {
          const last = c.outputs[c.outputs.length - 1];
          if (last?.output_type === "stream" && last.name === msg.name) {
            return { ...c, outputs: [...c.outputs.slice(0, -1), { ...last, text: last.text + msg.text }] };
          }
          const out: StreamOutput = { output_type: "stream", name: msg.name, text: msg.text };
          return { ...c, outputs: [...c.outputs, out] };
        }

        if (msg.type === "execute_result") {
          const out: ExecuteResultOutput = { output_type: "execute_result", execution_count: msg.execution_count, data: msg.data };
          return { ...c, execution_count: msg.execution_count, outputs: [...c.outputs, out] };
        }

        if (msg.type === "display_data") {
          const out: DisplayDataOutput = { output_type: "display_data", data: msg.data };
          return { ...c, outputs: [...c.outputs, out] };
        }

        if (msg.type === "error") {
          const out: ErrorOutput = { output_type: "error", ename: msg.ename, evalue: msg.evalue, traceback: msg.traceback };
          return { ...c, outputs: [...c.outputs, out] };
        }

        if (msg.type === "status" && msg.execution_state === "idle") {
          return msg.execution_count !== undefined ? { ...c, execution_count: msg.execution_count } : c;
        }

        return c;
      });
      return { ...prev, cells };
    });

    if (msg.type === "status" && msg.execution_state === "idle") {
      const next = pendingCells.current.shift();
      if (next) {
        runCell(next);
      } else {
        setRunningCellId(null);
        setSessionStatus("idle");
        saveNotebook();
      }
    }
  }, [saveNotebook]);

  const flashCell = (cellId: string, message: string) => {
    setCellFlash({ cellId, message });
    setTimeout(() => setCellFlash(null), 4000);
  };

  // ── Run cell ────────────────────────────────────────────────────────────
  const runCell = (cell: NotebookCell) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      flashCell(cell.id, "Start a session before running cells.");
      return;
    }
    setNotebook((prev) => prev
      ? { ...prev, cells: prev.cells.map((c) => c.id === cell.id ? { ...c, outputs: [], execution_count: null } : c) }
      : prev
    );
    setRunningCellId(cell.id);
    setSessionStatus("busy");
    wsRef.current.send(JSON.stringify({ type: "execute", cell_id: cell.id, source: cell.source }));
  };

  const runAll = () => {
    if (!notebook) return;
    const code = notebook.cells.filter((c) => c.cell_type === "code");
    if (!code.length) return;
    pendingCells.current = code.slice(1);
    runCell(code[0]);
  };

  // ── Session controls ────────────────────────────────────────────────────
  const startSession = async () => {
    setSessionStatus("starting");
    try { await api.startSession(id!); }
    catch (e) { setError(String(e)); setSessionStatus(null); }
  };

  const stopSession = async () => {
    setSessionStatus("stopping" as SessionStatus);
    pendingCells.current = [];
    setRunningCellId(null);
    try {
      await saveNotebook();
      await api.stopSession(id!);
    } catch (e) { setError(String(e)); }
    setSessionStatus(null);
  };

  const interrupt = async () => {
    pendingCells.current = [];
    await api.interrupt(id!).catch(console.error);
    setRunningCellId(null);
    setSessionStatus("idle");
  };

  const handleNotebookChange = useCallback((nb: NotebookContent) => {
    setNotebook(nb);
    setSaved(false);
  }, []);

  if (error) {
    return (
      <div style={{ padding: 40, color: "#f85149", fontFamily: "monospace", fontSize: 13 }}>
        Error: {error}
      </div>
    );
  }

  if (!detail || !notebook) {
    return (
      <div style={{ padding: 40, color: "#444", fontFamily: "monospace", fontSize: 13 }}>
        Loading...
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#0a0a0a" }}>
      <NotebookTopBar
        name={detail.name}
        sessionStatus={sessionStatus}
        saved={saved}
        onStartSession={startSession}
        onStopSession={stopSession}
        onRunAll={runAll}
        onInterrupt={interrupt}
        onSave={() => saveNotebook()}
        onBack={() => navigate("/")}
      />

      {!sessionStatus && (
        <div style={{ textAlign: "center", padding: "10px 0 4px", color: "#333", fontSize: 11, letterSpacing: 0.5 }}>
          no active session — start one to run cells
        </div>
      )}

      <NotebookEditor
        notebook={notebook}
        runningCellId={runningCellId}
        cellFlash={cellFlash}
        onChange={handleNotebookChange}
        onRunCell={runCell}
        onSave={saveNotebook}
      />
    </div>
  );
}
