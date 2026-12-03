import React, { useState } from "react";
import { Plus, Edit2, Trash2, X, Save } from "lucide-react";

// Helper that builds add / update / delete handlers for a list stored in React state.
export const makeCrud = (setList) => ({
  onAdd: (text) => setList((l) => [...l, { id: Date.now(), text }]),
  onUpdate: (id, text) => setList((l) => l.map((x) => (x.id === id ? { ...x, text } : x))),
  onDelete: (id) => setList((l) => l.filter((x) => x.id !== id)),
});

export default function EditableList({
  items, onAdd, onUpdate, onDelete,
  placeholder = "Add item...", renderBullet, textClass = "text-soft-glass",
}) {
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [newText, setNewText] = useState("");

  const startEdit = (it) => { setEditingId(it.id); setEditText(it.text); };
  const saveEdit = () => {
    if (editText.trim()) onUpdate(editingId, editText.trim());
    setEditingId(null);
  };
  const add = (e) => {
    e.preventDefault();
    if (!newText.trim()) return;
    onAdd(newText.trim());
    setNewText("");
  };

  return (
    <div className="space-y-2">
      {items.length === 0 && <p className="text-xs text-soft-glass">Nothing here yet. Add one below.</p>}
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.id} className="flex items-start gap-2 text-xs">
            {renderBullet ? renderBullet(it, i) : <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-electric-emerald shrink-0" />}
            {editingId === it.id ? (
              <>
                <input
                  autoFocus
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditingId(null); }}
                  className="flex-1 bg-midnight border border-white/10 rounded-md px-2 py-1 text-xs text-white-text focus:outline-none focus:border-electric-emerald"
                />
                <button onClick={saveEdit} title="Save" className="text-electric-emerald p-1"><Save size={14} /></button>
                <button onClick={() => setEditingId(null)} title="Cancel" className="text-soft-glass p-1"><X size={14} /></button>
              </>
            ) : (
              <>
                <span className={`flex-1 ${textClass}`}>{it.text}</span>
                <button onClick={() => startEdit(it)} title="Edit" className="text-soft-glass hover:text-electric-emerald p-1"><Edit2 size={13} /></button>
                <button onClick={() => onDelete(it.id)} title="Delete" className="text-soft-glass hover:text-warm-copper p-1"><Trash2 size={13} /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2 pt-1">
        <input
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder={placeholder}
          className="flex-1 bg-midnight border border-white/10 rounded-md px-2 py-1.5 text-xs text-white-text focus:outline-none focus:border-electric-emerald placeholder-soft-glass/50"
        />
        <button type="submit" className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition">
          <Plus size={14} /> Add
        </button>
      </form>
    </div>
  );
}