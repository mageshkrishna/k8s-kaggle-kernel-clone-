import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import type { NotebookMeta, SessionStatus } from "../types";

const C = {
  bg: "#0a0a0a", surface: "#111", border: "#444", borderHover: "#5a5a5a",
  text: "#e0e0e0", dim: "#666", accent: "#4080ff",
  green: "#2ea043", red: "#f85149", yellow: "#c9a227",
};

function statusDot(s: SessionStatus) {
  const color = s === "idle" ? C.green : s === "busy" ? C.red : s === "starting" ? C.yellow : C.dim;
  const label = s ?? "no session";
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: color, display: "inline-block" }} />
      {label}
    </span>
  );
}

export default function NotebookList() {
  const [notebooks, setNotebooks] = useState<NotebookMeta[]>([]);
  const navigate = useNavigate();

  const load = () => api.listNotebooks().then(setNotebooks).catch(console.error);
  useEffect(() => { load(); }, []);

  const create = async () => {
    const name = prompt("Notebook name:", "Untitled");
    if (!name) return;
    const nb = await api.createNotebook(name);
    navigate(`/notebooks/${nb.id}`);
  };

  const del = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm("Delete this notebook?")) return;
    await api.deleteNotebook(id);
    load();
  };

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: "48px 24px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 28, borderBottom: `1px solid ${C.border}`, paddingBottom: 16 }}>
        <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: 2, textTransform: "uppercase", color: C.dim }}>Notebooks</span>
        <button onClick={create} style={btnStyle(C.accent)}>+ New</button>
      </div>

      {notebooks.length === 0 && (
        <p style={{ color: C.dim, fontSize: 13 }}>No notebooks yet.</p>
      )}

      {notebooks.map((nb) => (
        <div key={nb.id}
          onClick={() => navigate(`/notebooks/${nb.id}`)}
          style={{
            display: "flex", justifyContent: "space-between", alignItems: "center",
            padding: "12px 16px", background: C.surface, border: `1px solid ${C.border}`,
            marginBottom: 4, cursor: "pointer", transition: "border-color .15s",
          }}
          onMouseEnter={e => (e.currentTarget.style.borderColor = C.borderHover)}
          onMouseLeave={e => (e.currentTarget.style.borderColor = C.border)}
        >
          <span style={{ fontSize: 13, color: C.text }}>{nb.name}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {statusDot(nb.session_status)}
            <button
              onClick={(e) => del(e, nb.id)}
              style={{ background: "none", border: "none", color: C.dim, cursor: "pointer", fontSize: 13, padding: "0 4px" }}
            >
              x
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

function btnStyle(bg: string, disabled = false): React.CSSProperties {
  return {
    padding: "5px 14px", background: disabled ? "#1a1a1a" : bg,
    color: disabled ? C.dim : "#fff", border: `1px solid ${disabled ? "#2a2a2a" : bg}`,
    borderRadius: 2, cursor: disabled ? "not-allowed" : "pointer", fontSize: 12,
    fontFamily: "inherit", letterSpacing: 0.5,
  };
}

const C2 = C; export { C2 as colors };
