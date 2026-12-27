import React, { useEffect, useState } from "react";
import { Plus, Trash2, CheckCircle2, Circle, ClipboardList, Edit2, Save, X } from "lucide-react";
import { api } from "../../api";

const STORAGE_KEY = "project-arrow-verifier-checklist-v1";

const INITIAL_CHECKLIST = [
  { id: 1, task: "Verify electricity meter readings against bill", completed: true },
  { id: 2, task: "Confirm diesel purchase receipts", completed: false },
  { id: 3, task: "Check LPG cylinder delivery notes", completed: true },
  { id: 4, task: "Validate water extraction limits (NWSDB)", completed: false },
];

function loadItems() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_CHECKLIST;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : INITIAL_CHECKLIST;
  } catch {
    return INITIAL_CHECKLIST;
  }
}

export default function CertificationChecklist() {
  const [items, setItems] = useState(loadItems);
  const [newTask, setNewTask] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");

  // persist every change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* ignore quota errors */
    }
  }, [items]);

  // CREATE
  const handleAddTask = (e) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    setItems([...items, { id: Date.now(), task: newTask.trim(), completed: false }]);
    setNewTask("");
  };

  // UPDATE (tick / untick) + audit (optional)
  const toggleItem = (id) => {
    const target = items.find((i) => i.id === id);
    const nextCompleted = !target?.completed;
    setItems(items.map((item) => (item.id === id ? { ...item, completed: !item.completed } : item)));

    // Fire-and-forget audit (does not block UI if backend offline)
    api
      .addAudit({
        entity_type: "checklist",
        entity_id: String(id),
        action: nextCompleted ? "checklist_checked" : "checklist_unchecked",
        actor_id: "verifier",
        notes: target?.task || "",
      })
      .catch(() => {});
  };

  // UPDATE (edit text)
  const startEdit = (item) => {
    setEditingId(item.id);
    setEditText(item.task);
  };
  const saveEdit = () => {
    if (editText.trim()) {
      setItems(items.map((item) => (item.id === editingId ? { ...item, task: editText.trim() } : item)));
    }
    setEditingId(null);
  };

  // DELETE
  const deleteItem = (id) => setItems(items.filter((item) => item.id !== id));

  const completedCount = items.filter((i) => i.completed).length;
  const progressPercent = items.length === 0 ? 0 : Math.round((completedCount / items.length) * 100);

  return (
    <div className="max-w-3xl mx-auto w-full">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-white-text mb-2 flex items-center gap-2">
          <ClipboardList className="text-electric-emerald" size={24} />
          Verification Checklist
        </h2>
        <p className="text-soft-glass text-sm">
          Manage the required steps for verifying a property's monthly submission.
        </p>
      </div>

      {/* Progress Bar */}
      <div className="glass-panel p-5 rounded-xl mb-6">
        <div className="flex justify-between items-end mb-2">
          <span className="text-sm font-medium text-white-text">Verification Progress</span>
          <span className="text-sm text-electric-emerald font-bold">{progressPercent}%</span>
        </div>
        <div className="w-full h-2 bg-midnight rounded-full overflow-hidden border border-white/5">
          <div
            className="h-full bg-electric-emerald rounded-full transition-all duration-500"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <p className="text-xs text-soft-glass mt-2">
          {completedCount} of {items.length} tasks completed
        </p>
      </div>

      {/* Add Task Form */}
      <form onSubmit={handleAddTask} className="flex gap-2 mb-6">
        <input
          type="text"
          value={newTask}
          onChange={(e) => setNewTask(e.target.value)}
          placeholder="Add a new verification step..."
          className="flex-1 bg-midnight border border-white/10 rounded-lg px-4 py-2 text-sm text-white-text focus:outline-none focus:border-electric-emerald placeholder-soft-glass/50"
        />
        <button
          type="submit"
          className="bg-electric-emerald text-midnight font-bold px-4 py-2 rounded-lg text-sm hover:bg-luminous-mint transition flex items-center gap-2"
        >
          <Plus size={16} /> Add
        </button>
      </form>

      {/* Checklist Items */}
      <div className="glass-panel rounded-xl overflow-hidden">
        {items.length === 0 ? (
          <div className="p-8 text-center text-soft-glass text-sm">
            No checklist items yet. Add one above to get started.
          </div>
        ) : (
          <ul className="divide-y divide-white/5">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 p-4 hover:bg-white/5 transition-colors">
                <button onClick={() => toggleItem(item.id)} className="flex-shrink-0 focus:outline-none">
                  {item.completed ? (
                    <CheckCircle2 className="text-electric-emerald" size={20} />
                  ) : (
                    <Circle className="text-soft-glass hover:text-white-text transition-colors" size={20} />
                  )}
                </button>

                {editingId === item.id ? (
                  <>
                    <input
                      autoFocus
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit();
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      className="flex-1 bg-midnight border border-white/10 rounded-md px-3 py-1.5 text-sm text-white-text focus:outline-none focus:border-electric-emerald"
                    />
                    <button onClick={saveEdit} title="Save" className="text-electric-emerald p-1">
                      <Save size={16} />
                    </button>
                    <button onClick={() => setEditingId(null)} title="Cancel" className="text-soft-glass p-1">
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    <span className={`flex-1 text-sm ${item.completed ? "text-soft-glass line-through" : "text-white-text"}`}>
                      {item.task}
                    </span>
                    <button
                      onClick={() => startEdit(item)}
                      title="Edit"
                      className="text-soft-glass hover:text-electric-emerald transition-colors p-1"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      title="Delete"
                      className="text-soft-glass hover:text-warm-copper transition-colors p-1"
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}