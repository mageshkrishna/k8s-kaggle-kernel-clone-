import { v4 as uuidv4 } from "uuid";
import Cell from "./Cell";
import type { NotebookCell, NotebookContent } from "../types";

const C = { border: "#444", dim: "#444", text: "#666" };

interface Props {
  notebook: NotebookContent;
  runningCellId: string | null;
  cellFlash: { cellId: string; message: string } | null;
  onChange: (nb: NotebookContent) => void;
  onRunCell: (cell: NotebookCell) => void;
  onSave: (nb: NotebookContent) => void;
}

export default function NotebookEditor({ notebook, runningCellId, cellFlash, onChange, onRunCell, onSave }: Props) {
  const updateCells = (cells: NotebookCell[], save = false) => {
    const nb = { ...notebook, cells };
    onChange(nb);
    if (save) onSave(nb);
  };

  const updateSource = (id: string, source: string) =>
    updateCells(notebook.cells.map((c) => (c.id === id ? { ...c, source } : c)));

  const deleteCell = (id: string) =>
    updateCells(notebook.cells.filter((c) => c.id !== id), true);

  const addBelow = (afterId: string) => {
    const idx = notebook.cells.findIndex((c) => c.id === afterId);
    const newCell: NotebookCell = {
      id: uuidv4(), cell_type: "code", source: "",
      execution_count: null, outputs: [], metadata: {},
    };
    const cells = [...notebook.cells];
    cells.splice(idx + 1, 0, newCell);
    updateCells(cells);
  };

  const addFirst = () => {
    const newCell: NotebookCell = {
      id: uuidv4(), cell_type: "code", source: "",
      execution_count: null, outputs: [], metadata: {},
    };
    updateCells([newCell, ...notebook.cells]);
  };

  return (
    <div style={{ padding: "12px 20px", maxWidth: 980, margin: "0 auto" }}>
      {notebook.cells.length === 0 && (
        <button onClick={addFirst} style={addBtnStyle}>+ Add first cell</button>
      )}

      {notebook.cells.map((cell) => (
        <Cell
          key={cell.id}
          cell={cell}
          running={cell.id === runningCellId}
          flashMessage={cellFlash?.cellId === cell.id ? cellFlash.message : null}
          onSourceChange={(src) => updateSource(cell.id, src)}
          onRun={() => onRunCell(cell)}
          onDelete={() => deleteCell(cell.id)}
          onAddBelow={() => addBelow(cell.id)}
        />
      ))}

      {notebook.cells.length > 0 && (
        <button
          onClick={() => addBelow(notebook.cells[notebook.cells.length - 1].id)}
          style={addBtnStyle}
        >
          + cell
        </button>
      )}
    </div>
  );
}

const addBtnStyle: React.CSSProperties = {
  marginTop: 6, width: "100%", padding: "7px",
  background: "transparent", border: `1px dashed #1e1e1e`,
  cursor: "pointer", color: "#444", fontSize: 11,
  fontFamily: "inherit", letterSpacing: 0.5,
};
