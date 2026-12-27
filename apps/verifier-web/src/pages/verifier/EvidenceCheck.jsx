import React, { useEffect, useState } from "react";
import { FileText, Check, X, AlertTriangle, Trash2, ShieldCheck, Copy, Link2 } from "lucide-react";
import { api } from "../../api";

const short = (h) => (h ? h.slice(0, 12) + "…" + h.slice(-6) : "");

export default function EvidenceCheck() {
  const [online, setOnline] = useState(null);
  const [pending, setPending] = useState([]);
  const [batches, setBatches] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [regFile, setRegFile] = useState(null);
  const [regResult, setRegResult] = useState(null);
  const [dupResult, setDupResult] = useState(null);
  const [sealResult, setSealResult] = useState(null);
  const [verFile, setVerFile] = useState(null);
  const [verResult, setVerResult] = useState(null);
  const [signedResult, setSignedResult] = useState(null);
  const [inputKey, setInputKey] = useState(0);

  const refresh = async () => {
    try {
      const [p, b] = await Promise.all([api.getPending(), api.getBatches()]);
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

  const handleRegister = () =>
    run(async () => {
      const res = await api.registerEvidence(regFile);
      setRegResult(res);
      setRegFile(null);
      setInputKey((k) => k + 1);
      await refresh();
    });

  const handleCheckDuplicate = () =>
    run(async () => {
      setDupResult(await api.checkDuplicate(regFile));
    });

  const handleSeal = () =>
    run(async () => {
      setSealResult(await api.sealBatch());
      await refresh();
    });

  const handleDelete = (hash) =>
    run(async () => {
      await api.deletePending(hash);
      await refresh();
    });

  const handleVerify = () =>
    run(async () => {
      setVerResult(await api.verifyEvidence(verFile));
    });

  const handleAnchor = (batchId) =>
    run(async () => {
      await api.anchorBatch(batchId);
      await refresh();
    });

  const handleSign = async (batch) => {
    await run(async () => {
      const res = await api.signStatement({
        batch_id: batch.batch_id,
        root: batch.root,
        count: batch.count,
        decision: "verified",
        verifier: "savinthi",
      });
      setSignedResult(res);
    });
  };

  const copyProofLink = (id) => {
    const url = `${window.location.origin}/public/proof/${id}`;
    navigator.clipboard?.writeText(url);
  };

  const card = "glass-panel rounded-xl p-5";
  const btn =
    "px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition disabled:opacity-40 disabled:cursor-not-allowed";
  const btnGhost =
    "px-3 py-1.5 rounded-md border border-white/10 text-xs text-soft-glass hover:bg-white/5 transition";
  const fileInput =
    "block w-full text-xs text-soft-glass file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border file:border-white/10 file:bg-midnight file:text-soft-glass file:text-xs";

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6">
      <div className="flex justify-between items-end">
        <div>
          <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
            <FileText className="text-electric-emerald" size={24} /> Evidence check
          </h2>
          <p className="text-soft-glass text-sm max-w-xl">
            Fingerprint each bill with SHA-256, seal pending fingerprints into a Merkle root, anchor the
            root, and sign a verifiable statement. Edit any file slightly and the check fails.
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
          <p className="text-warm-copper font-semibold mb-1 flex items-center gap-1">
            <AlertTriangle size={14} /> The verifier API is not running.
          </p>
          <pre className="mt-2 bg-midnight rounded-md p-3 text-white-text overflow-x-auto">{`cd services/verifier-api
python -m uvicorn app:app --reload --port 8001`}</pre>
          <button onClick={refresh} className="mt-3 px-3 py-1.5 rounded-md border border-white/10 hover:bg-white/5">
            Try again
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl p-3 border border-warm-copper/30 bg-warm-copper/10 text-xs text-warm-copper flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError("")}>
            <X size={14} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        {/* STEP 1 — Register */}
        <div className={card}>
          <h3 className="text-white-text font-semibold text-sm mb-1">1. Register a bill</h3>
          <p className="text-[11px] text-soft-glass mb-3">
            SHA-256 fingerprint + perceptual hash for duplicate detection.
          </p>
          <input
            key={"r" + inputKey}
            type="file"
            className={fileInput}
            onChange={(e) => {
              setRegFile(e.target.files[0] || null);
              setRegResult(null);
              setDupResult(null);
            }}
          />
          <div className="flex gap-2 mt-3">
            <button onClick={handleRegister} disabled={!regFile || busy || !online} className={btn}>
              Register
            </button>
            <button onClick={handleCheckDuplicate} disabled={!regFile || busy || !online} className={btnGhost}>
              Check duplicate
            </button>
          </div>

          {regResult && (
            <div className="mt-3 text-xs space-y-1">
              <p className={regResult.duplicate_count > 0 ? "text-warm-copper" : "text-electric-emerald"}>
                {regResult.duplicate_count > 0
                  ? `Exact duplicate: ${regResult.duplicate_count} other submission(s)`
                  : "Registered."}
              </p>
              {(regResult.near_duplicates || []).length > 0 && (
                <p className="text-warm-copper">
                  Near-duplicate images: {regResult.near_duplicates.length}
                </p>
              )}
              <p className="text-soft-glass font-mono break-all">{regResult.sha256}</p>
              {regResult.phash && (
                <p className="text-[10px] text-soft-glass font-mono">phash: {regResult.phash}</p>
              )}
            </div>
          )}

          {dupResult && (
            <div className="mt-3 text-xs border border-white/10 rounded-md p-2">
              <p className={dupResult.is_duplicate ? "text-warm-copper" : "text-electric-emerald"}>
                {dupResult.is_duplicate ? "Duplicate detected" : "No duplicate found"}
              </p>
              <p className="text-soft-glass">
                exact: {dupResult.exact_duplicates} · near: {dupResult.near_duplicates}
              </p>
            </div>
          )}

          <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mt-5 mb-2">
            Waiting to be sealed ({pending.length})
          </h4>
          {pending.length === 0 ? (
            <p className="text-xs text-soft-glass">Nothing waiting.</p>
          ) : (
            <ul className="space-y-1">
              {pending.map((p) => (
                <li key={p.sha256} className="flex items-center gap-2 text-xs border-b border-white/5 py-1.5">
                  <FileText size={12} className="text-electric-emerald shrink-0" />
                  <span className="text-white-text truncate flex-1">{p.filename}</span>
                  <span className="font-mono text-[10px] text-soft-glass">{short(p.sha256)}</span>
                  <button
                    onClick={() => handleDelete(p.sha256)}
                    title="Remove (only before sealing)"
                    className="text-soft-glass hover:text-warm-copper p-1"
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* STEP 2 — Seal & anchor */}
        <div className={card}>
          <h3 className="text-white-text font-semibold text-sm mb-1">2. Seal &amp; anchor the batch</h3>
          <p className="text-[11px] text-soft-glass mb-3">
            Combines pending fingerprints into one Merkle root, then anchors it (dry-run or Polygon Amoy).
          </p>
          <div className="flex gap-2">
            <button onClick={handleSeal} disabled={pending.length === 0 || busy || !online} className={btn}>
              Seal batch
            </button>
            <button onClick={() => run(async () => { await api.anchorAll(); await refresh(); })} disabled={busy || !online} className={btnGhost}>
              Anchor all unanchored
            </button>
          </div>

          {sealResult && (
            <div className="mt-3 text-xs">
              <p className="text-electric-emerald">
                Batch sealed with {sealResult.count} file(s).
              </p>
              <p className="text-soft-glass mt-1">Merkle root:</p>
              <p className="text-white-text font-mono break-all">{sealResult.root}</p>
              <p className="text-[10px] text-soft-glass mt-1">batch_id: {sealResult.batch_id}</p>
            </div>
          )}

          <h4 className="text-[11px] text-soft-glass uppercase tracking-wider mt-5 mb-2">
            Sealed batches ({batches.length})
          </h4>
          {batches.length === 0 ? (
            <p className="text-xs text-soft-glass">No batches yet.</p>
          ) : (
            <ul className="space-y-2">
              {batches.map((b) => (
                <li key={b.batch_id} className="border border-white/10 rounded-md p-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-white-text font-semibold">Batch {b.batch_id.slice(0, 8)}…</span>
                    <span className="text-soft-glass">
                      {b.count} file(s) · {new Date(b.sealed_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-soft-glass mt-1" title={b.root}>
                    {short(b.root)}
                  </p>
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    {b.anchored ? (
                      <span className="px-2 py-0.5 rounded-full text-[9px] border text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20">
                        Anchored · {b.anchor_mode || "on-chain"}
                      </span>
                    ) : (
                      <button onClick={() => handleAnchor(b.batch_id)} className={btnGhost}>
                        Anchor
                      </button>
                    )}
                    <button onClick={() => handleSign(b)} className={btnGhost}>
                      Sign statement
                    </button>
                  </div>
                  {b.anchor_tx && (
                    <p className="text-[10px] font-mono text-soft-glass mt-1 break-all">
                      tx: {b.anchor_tx}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* STEP 3 — Verify */}
      <div className={card}>
        <h3 className="text-white-text font-semibold text-sm mb-1">3. Check a file</h3>
        <p className="text-[11px] text-soft-glass mb-3">
          Verify a file against sealed batches (Merkle proof). Try the original, then edit a copy.
        </p>
        <div className="flex gap-3 items-center">
          <input
            key={"v" + inputKey}
            type="file"
            className={fileInput}
            onChange={(e) => {
              setVerFile(e.target.files[0] || null);
              setVerResult(null);
            }}
          />
          <button onClick={handleVerify} disabled={!verFile || busy || !online} className={btn}>
            Check
          </button>
        </div>

        {verResult && (
          <div
            className={`mt-4 rounded-lg border p-4 ${
              verResult.valid
                ? "border-electric-emerald/40 bg-electric-emerald/10 text-electric-emerald"
                : "border-warm-copper/40 bg-warm-copper/10 text-warm-copper"
            }`}
          >
            <p className="font-bold text-sm flex items-center gap-2">
              {verResult.valid ? <Check size={16} /> : <X size={16} />}
              {verResult.sealed
                ? verResult.valid
                  ? "Genuine — Merkle proof valid"
                  : "Sealed but proof FAILED"
                : "Not sealed / not found"}
            </p>
            {verResult.sealed && (
              <p className="text-xs mt-1 text-white-text">
                Batch {verResult.batch_id?.slice(0, 8)}… · anchored:{" "}
                {verResult.anchored ? "yes" : "no"}
              </p>
            )}
            {verResult.message && (
              <p className="text-xs mt-1 text-white-text">{verResult.message}</p>
            )}
            <p className="text-[10px] font-mono mt-2 break-all text-soft-glass">
              Fingerprint: {verResult.sha256}
            </p>
          </div>
        )}
      </div>

      {/* STEP 4 — Signed statement result */}
      {signedResult && (
        <div className={card}>
          <h3 className="text-white-text font-semibold text-sm mb-2 flex items-center gap-2">
            <ShieldCheck className="text-electric-emerald" size={16} /> Signed verification statement
          </h3>
          <p className="text-xs text-soft-glass mb-2">
            Public proof link (QR target):{" "}
            <span className="text-white-text font-mono break-all">
              {`${window.location.origin}/public/proof/${signedResult.id}`}
            </span>
          </p>
          <button onClick={() => copyProofLink(signedResult.id)} className={btnGhost}>
            <Copy size={12} className="inline mr-1" /> Copy public link
          </button>
          <pre className="mt-3 text-[10px] bg-midnight border border-white/10 rounded-md p-3 overflow-auto text-soft-glass">
            {JSON.stringify(signedResult.statement, null, 2)}
          </pre>
          <p className="text-[10px] text-soft-glass mt-2 break-all">
            <Link2 size={10} className="inline mr-1" />
            signature: {signedResult.signature?.slice(0, 40)}…
          </p>
        </div>
      )}
    </div>
  );
}