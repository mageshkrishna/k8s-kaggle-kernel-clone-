import type { SessionStatus } from "../types";

const C = {
  bg: "#0d0d0d", border: "#444", text: "#ccc", dim: "#555",
  accent: "#4080ff", green: "#2ea043", red: "#f85149", yellow: "#c9a227",
};

function btn(bg: string, border: string, disabled = false): React.CSSProperties {
  return {
    padding: "4px 12px", fontSize: 11, fontFamily: "inherit", letterSpacing: 0.5,
    background: disabled ? "transparent" : bg, color: disabled ? C.dim : "#e0e0e0",
    border: `1px solid ${disabled ? "#252525" : border}`, borderRadius: 2,
    cursor: disabled ? "not-allowed" : "pointer", whiteSpace: "nowrap",
  };
}

function Spinner() {
  return (
    <span style={{
      display: "inline-block", width: 10, height: 10,
      border: "1.5px solid #555", borderTopColor: "#aaa",
      borderRadius: "50%", animation: "spin 0.7s linear infinite",
      verticalAlign: "middle", marginRight: 5,
    }} />
  );
}

const STATUS: Record<string, { label: string; color: string }> = {
  idle:     { label: "idle",     color: "#2ea043" },
  busy:     { label: "busy",     color: "#c9a227" },
  starting: { label: "starting", color: "#4080ff" },
  stopping: { label: "stopping", color: "#555"    },
  stopped:  { label: "stopped",  color: "#333"    },
};

interface Props {
  name: string;
  sessionStatus: SessionStatus;
  saved: boolean;
  onStartSession: () => void;
  onStopSession: () => void;
  onRunAll: () => void;
  onInterrupt: () => void;
  onSave: () => void;
  onBack: () => void;
}

export default function NotebookTopBar({
  name, sessionStatus, saved,
  onStartSession, onStopSession, onRunAll, onInterrupt, onSave, onBack,
}: Props) {
  const s = STATUS[sessionStatus ?? "stopped"] ?? STATUS.stopped;
  const transitioning = sessionStatus === "starting" || sessionStatus === "stopping";
  const active = sessionStatus === "idle" || sessionStatus === "busy";

  return (
    <div style={{
      position: "sticky", top: 0, zIndex: 100,
      display: "flex", alignItems: "center", gap: 10,
      padding: "7px 16px", background: C.bg,
      borderBottom: `1px solid ${C.border}`,
    }}>
      <button onClick={onBack} style={{ background: "none", border: "none", cursor: "pointer", color: C.dim, fontSize: 14, padding: "0 4px", fontFamily: "inherit" }}>
        &larr;
      </button>

      <span style={{ color: C.text, fontSize: 12, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {name}
      </span>

      {/* Status indicator */}
      <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: s.color, minWidth: 70 }}>
        {transitioning ? <Spinner /> : (
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.color, display: "inline-block" }} />
        )}
        {s.label}
      </span>

      <div style={{ width: 1, height: 16, background: C.border }} />

      {/* Save button — always visible */}
      <button style={btn("transparent", saved ? "#252525" : "#4080ff")} onClick={onSave}>
        {saved ? "saved" : "save"}
      </button>

      <div style={{ width: 1, height: 16, background: C.border }} />

      {/* Session controls */}
      {!active && !transitioning && (
        <button style={btn("#142a45", C.accent)} onClick={onStartSession}>
          Start Session
        </button>
      )}

      {active && sessionStatus === "idle" && (
        <button style={btn("#0d2a1a", "#2ea043")} onClick={onRunAll}>
          Run All
        </button>
      )}

      {active && sessionStatus === "busy" && (
        <button style={btn("#2a1010", C.red)} onClick={onInterrupt}>
          Interrupt
        </button>
      )}

      {active && (
        <button style={btn("transparent", "#333", transitioning)} onClick={onStopSession} disabled={transitioning}>
          Stop
        </button>
      )}
    </div>
  );
}
