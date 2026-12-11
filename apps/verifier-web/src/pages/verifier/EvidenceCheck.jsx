import React, { useEffect, useState } from "react";
import { FileText, Check, X, AlertTriangle, Trash2 } from "lucide-react";

// Address of the Python API (services/verifier-api). Change with VITE_API_URL if needed.
const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

async function call(path, options) {
  const res = await fetch(API + path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`);
  return data;
}

const short = (h) => (h ? h.slice(0, 12) + "…" + h.slice(-6) : "");

const RESULT = {
  genuine: { cls: "border-electric-emerald/40 bg-electric-emerald/10 text-electric-emerald", title: "Genuine" },
  pending: { cls: "border-sunset-gold/40 bg-sunset-gold/10 text-sunset-gold", title: "Registered, not sealed yet" },
  edited: { cls: "border-warm-copper/40 bg-warm-copper/10 text-warm-copper", title: "Edited" },
  not_found: { cls: "border-warm-copper/40 bg-warm-copper/10 text-warm-copper", title: "Not found" },
};

function resultText(r) {
  if (r.status === "genuine")
    return `This file matches "${r.registered_as}" in batch #${r.batch_id}. The Merkle proof checks out against the batch root.`;
  if (r.status === "pending")
    return `This file matches "${r.registered_as}", but it is not in a sealed batch yet, so it is not protected. Seal the batch first.`;
  if (r.status === "edited")
    return `A file called "${r.registered_as}" was registered, but this file's fingerprint is different. It has been changed.`;
  return "This file was never registered. It is not part of any batch.";
}

export default function EvidenceCheck() {
  const [online, setOnline] = useState(null);
  const [pending, setPending] = useState([]);
  const [batches, setBatches] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [regFile, setRegFile] = useState(null);
  const [regResult, setRegResult] = useState(null);
  const [sealResult, setSealResult] = useState(null);
  const [verFile, setVerFile] = useState(null);
  const [verResult, setVerResult] = useState(null);
  const [inputKey, setInputKey] = useState(0); // used to clear file inputs

  const refresh = async () => {
    try {
      const [p, b] = await Promise.all([call("/evidence/pending"), call("/batches")]);
      setPending(p);
      setBatches(b);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  // Wrap an action so errors show on screen
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const upload = (path, file) => {
    const fd = new FormData();
    fd.append("file", file);
    return call(path, { method: "POST", body: fd });
  };

  // CREATE
  const handleRegister = () =>
    run(async () => {
      setRegResult(await upload("/evidence/register", regFile));
      setRegFile(null);
      setInputKey((k) => k + 1);
      await refresh();
    });

  const handleSeal = () =>
    run(async () => {
      setSealResult(await call("/batches/seal", { method: "POST" }));
      await refresh();
    });

  // DELETE (only unsealed items)
  const handleDelete = (hash) =>
    run(async () => {
      await call(`/evidence/pending/${hash}`, { method: "DELETE" });
      await refresh();
    });

  const handleVerify = () =>
    run(async () => {
      setVerResult(await upload("/evidence/verify", verFile));
    });

  const card = "glass-panel rounded-xl p-5";
  const btn = "px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition disabled:opacity-40 disabled:cursor-not-allowed";
  const fileInput = "block w-full text-xs text-soft-glass file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border file:border-white/10 file:bg-midnight file:text-soft-glass file:text-xs";

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6">
      <div className="flex justify-between items-end">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <FileText className="text-electric-emerald" size={24} /> Evidence check
          </h2>
          <p className="text-soft-glass text-sm max-w-xl">
            Give each bill a SHA-256 fingerprint, group fingerprints into a batch with one Merkle root, then check any file
            against the batch. If a file is edited, even slightly, the check fails.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-[11px] border ${
            online === null
              ? "text-soft-glass border-white/10"
              : online
              ? "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20"
              : "text-warm-copper bg-warm-copper/10 border-warm-copper/20"
          }`}
        >
          {online === null ? "Checking API…" : online ? "API connected" : "API not running"}
        </span>
      </div>

      {online === false && (
        <div className="glass-panel rounded-xl p-4 border border-warm-copper/30 text-xs text-soft-glass">
          <p className="text-warm-copper font-semibold mb-1 flex items-center gap-1"><AlertTriangle size={14} /> The Python API is not running.</p>
          <p>Open a second terminal and run:</p>
          <pre className="mt-2 bg-midnight rounded-md p-3 text-white-text overflow-x-auto">{`cd services/verifier-api
pip install -r requirements.txt
python -m uvicorn app:app --reload --port 8000`}</pre>
          <button onClick={refresh} className="mt-3 px-3 py-1.5 rounded-md border border-white/10 hover:bg-white/5">Try again</button>
        </div>
      )}

      {error && (
        <div className="rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError("")}><X size={14} /></button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* STEP 1 */}
        <div className={card}>
          <h3 className="text-white-text font-semibold text-sm mb-1">1. Register a bill</h3>
          <p className="text-[11px] text-soft-glass mb-3">Choose a bill photo or PDF. Its fingerprint is stored.</p>
          <input key={"r" + inputKey} type="file" className={fileInput} onChange={(e) => setRegFile(e.target.files[0] || null)} />
          <button onClick={handleRegister} disabled={!regFile || busy || !online} className={`${btn} mt-3`}>Register</button>

          {regResult && (
            <div className="mt-3 text-xs">
              <p className={regResult.duplicate ? "text-warm-copper" : "text-electric-emerald"}>
                {regResult.duplicate ? "Duplicate: this exact file is already registered." : "Registered."}
              </p>
              <p className="text-soft-glass font-mono mt-1 break-all">{regResult.sha256}</p>
            </div>
          )}

          <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mt-5 mb-2">Waiting to be sealed ({pending.length})</h4>
          {pending.length === 0 ? (
            <p className="text-xs text-soft-glass">Nothing waiting.</p>
          ) : (
            <ul className="space-y-1">
              {pending.map((p) => (
                <li key={p.sha256} className="flex items-center gap-2 text-xs border-b border-white/5 py-1.5">
                  <FileText size={12} className="text-electric-emerald shrink-0" />
                  <span className="text-white-text truncate flex-1">{p.filename}</span>
                  <span className="font-mono text-[10px] text-soft-glass">{short(p.sha256)}</span>
                  <button onClick={() => handleDelete(p.sha256)} title="Remove (only before sealing)" className="text-soft-glass hover:text-warm-copper p-1">
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* STEP 2 */}
        <div className={card}>
          <h3 className="text-white-text font-semibold text-sm mb-1">2. Seal the batch</h3>
          <p className="text-[11px] text-soft-glass mb-3">
            Combines all waiting fingerprints into ONE Merkle root. In the final system this root is saved on the blockchain
            every night. Sealed batches cannot be changed.
          </p>
          <button onClick={handleSeal} disabled={pending.length === 0 || busy || !online} className={btn}>Seal batch</button>

          {sealResult && (
            <div className="mt-3 text-xs">
              <p className="text-electric-emerald">Batch #{sealResult.id} sealed with {sealResult.count} file(s).</p>
              <p className="text-soft-glass mt-1">Merkle root:</p>
              <p className="text-white-text font-mono break-all">{sealResult.root}</p>
            </div>
          )}

          <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mt-5 mb-2">Sealed batches ({batches.length})</h4>
          {batches.length === 0 ? (
            <p className="text-xs text-soft-glass">No batches yet.</p>
          ) : (
            <ul className="space-y-2">
              {batches.map((b) => (
                <li key={b.id} className="border border-white/10 rounded-md p-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-white-text font-semibold">Batch #{b.id}</span>
                    <span className="text-soft-glass">{b.count} file(s) · {new Date(b.created_at).toLocaleString()}</span>
                  </div>
                  <p className="font-mono text-[10px] text-soft-glass mt-1" title={b.root}>{short(b.root)}</p>
                  <p className="text-soft-glass mt-1 truncate">{b.files.join(", ")}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* STEP 3 */}
      <div className={card}>
        <h3 className="text-white-text font-semibold text-sm mb-1">3. Check a file</h3>
        <p className="text-[11px] text-soft-glass mb-3">
          Choose a file and see if it matches what was sealed. Try the original, then edit a copy and check again.
        </p>
        <div className="flex gap-3 items-center">
          <input key={"v" + inputKey} type="file" className={fileInput} onChange={(e) => { setVerFile(e.target.files[0] || null); setVerResult(null); }} />
          <button onClick={handleVerify} disabled={!verFile || busy || !online} className={btn}>Check</button>
        </div>

        {verResult && (
          <div className={`mt-4 rounded-lg border p-4 ${RESULT[verResult.status].cls}`}>
            <p className="font-bold text-sm flex items-center gap-2">
              {verResult.status === "genuine" ? <Check size={16} /> : <X size={16} />} {RESULT[verResult.status].title}
            </p>
            <p className="text-xs mt-1 text-white-text">{resultText(verResult)}</p>
            <p className="text-[10px] font-mono mt-2 break-all text-soft-glass">Fingerprint: {verResult.sha256}</p>
          </div>
        )}
      </div>
    </div>
  );
}