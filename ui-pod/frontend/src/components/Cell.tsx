import CodeMirror from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";
import type { NotebookCell } from "../types";

const C = {
  surface: "#111", cellBg: "#0d0d0d", border: "#444",
  borderActive: "#4080ff", gutter: "#0a0a0a",
  text: "#e0e0e0", dim: "#555", red: "#f85149", green: "#2ea043",
};

interface Props {
  cell: NotebookCell;
  running: boolean;
  flashMessage: string | null;
  onSourceChange: (source: string) => void;
  onRun: () => void;
  onDelete: () => void;
  onAddBelow: () => void;
}

export default function Cell({ cell, running, flashMessage, onSourceChange, onRun, onDelete, onAddBelow }: Props) {
  const isCode = cell.cell_type === "code";

  return (
    <div style={{
      display: "flex", marginBottom: 10,
      border: `1px solid ${running ? C.borderActive : C.border}`,
      background: C.cellBg,
      transition: "border-color .15s",
    }}>
      {/* Gutter */}
      <div style={{
        width: 48, background: C.gutter, borderRight: `1px solid ${C.border}`,
        display: "flex", flexDirection: "column", alignItems: "center",
        paddingTop: 8, gap: 6, flexShrink: 0, minHeight: 40,
      }}>
        {isCode && (
          <button
            onClick={onRun}
            disabled={running}
            title="Run cell"
            style={{
              background: "none", border: "none",
              cursor: running ? "wait" : "pointer",
              color: running ? C.dim : C.green,
              padding: "2px 4px", display: "flex", alignItems: "center",
            }}
          >
            {running ? (
              <span style={{
                display: "inline-block", width: 8, height: 8,
                border: "1.5px solid #555", borderTopColor: "#aaa",
                borderRadius: "50%", animation: "spin 0.7s linear infinite",
              }} />
            ) : (
              <svg width="11" height="11" viewBox="0 0 10 10" fill="currentColor">
                <polygon points="1,0 10,5 1,10" />
              </svg>
            )}
          </button>
        )}
        {isCode && (
          <span style={{ fontSize: 10, color: C.dim, userSelect: "none" }}>
            [{cell.execution_count ?? " "}]
          </span>
        )}
      </div>

      {/* Editor + output */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <CodeMirror
          value={cell.source}
          onChange={onSourceChange}
          extensions={isCode ? [python()] : []}
          theme={oneDark}
          basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false }}
          style={{ fontSize: 12 }}
        />

        {flashMessage && (
          <div style={{
            borderTop: `1px solid #2a1a00`, padding: "6px 12px",
            background: "#1a1200", color: "#c9a227", fontSize: 12,
            fontFamily: '"SF Mono", "Fira Code", monospace',
          }}>
            {flashMessage}
          </div>
        )}

        {isCode && cell.outputs.length > 0 && (
          <div style={{
            borderTop: `1px solid ${C.border}`,
            padding: "8px 12px",
            fontFamily: '"SF Mono", "Fira Code", monospace',
            fontSize: 12,
            background: "#080808",
          }}>
            {cell.outputs.map((out, i) => <OutputView key={i} output={out} />)}
          </div>
        )}
      </div>

      {/* Side actions */}
      <div style={{
        display: "flex", flexDirection: "column", gap: 2,
        padding: "6px 4px", background: C.gutter,
        borderLeft: `1px solid ${C.border}`,
      }}>
        <SideBtn title="Add cell below" onClick={onAddBelow}>+</SideBtn>
        <SideBtn title="Delete cell" onClick={onDelete} danger>
          <TrashIcon />
        </SideBtn>
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor">
      <rect x="1" y="3" width="10" height="1" />
      <rect x="4" y="1" width="4" height="1" rx="0.5" />
      <path d="M2 4l.7 7h6.6L10 4H2zm2 1h1l.3 5H4.3L4 5zm2.5 0h1l-.3 5H6.2L6.5 5z" />
    </svg>
  );
}

function SideBtn({ title, onClick, children, danger }: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      title={title}
      onClick={onClick}
      style={{
        background: "none", border: "none", cursor: "pointer",
        color: danger ? "#f85149" : "#555",
        fontSize: 12, padding: "2px 5px", fontFamily: "inherit",
        lineHeight: 1,
      }}
    >
      {children}
    </button>
  );
}

function OutputView({ output }: { output: NotebookCell["outputs"][number] }) {
  if (output.output_type === "stream") {
    const color = output.name === "stderr" ? "#f85149" : "#c8d3da";
    return <pre style={{ color, whiteSpace: "pre-wrap", margin: 0, lineHeight: 1.5 }}>{output.text}</pre>;
  }

  if (output.output_type === "execute_result" || output.output_type === "display_data") {
    const data = output.data;
    if (data["image/png"]) {
      return <img src={`data:image/png;base64,${data["image/png"]}`} style={{ maxWidth: "100%", display: "block" }} alt="output" />;
    }
    if (data["text/html"]) {
      return (
        <div style={{ color: "#c8d3da" }}
          dangerouslySetInnerHTML={{ __html: data["text/html"] }}
        />
      );
    }
    if (data["text/plain"]) {
      return <pre style={{ color: "#c8d3da", margin: 0, whiteSpace: "pre-wrap" }}>{data["text/plain"]}</pre>;
    }
  }

  if (output.output_type === "error") {
    const clean = output.traceback.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).join("\n");
    return (
      <pre style={{ color: "#f85149", margin: 0, whiteSpace: "pre-wrap" }}>
        {output.ename}: {output.evalue}{"\n"}{clean}
      </pre>
    );
  }

  return null;
}
