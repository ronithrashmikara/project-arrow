import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../api";
import { ShieldCheck, ShieldAlert, KeyRound, FileText } from "lucide-react";

export default function PublicVerify() {
  const { id } = useParams();
  const [proof, setProof] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    api
      .getPublicProof(id)
      .then((p) => {
        if (mounted) setProof(p);
      })
      .catch((e) => {
        if (mounted) setError(e.message || "Proof not found");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [id]);

  return (
    <div className="min-h-screen bg-midnight text-white-text p-6 font-sans">
      <div className="max-w-3xl mx-auto glass-panel rounded-xl p-6">
        <h1 className="text-xl font-bold mb-1 flex items-center gap-2">
          <ShieldCheck className="text-electric-emerald" size={22} />
          Public Evidence Proof
        </h1>
        <p className="text-soft-glass text-xs mb-6">
          Anyone can verify this proof. No login required.
        </p>

        {loading && <p className="text-sm text-soft-glass">Loading proof…</p>}

        {error && (
          <div className="rounded-lg border border-warm-copper/30 bg-warm-copper/10 p-4 text-sm text-warm-copper flex items-center gap-2">
            <ShieldAlert size={16} /> {error}
          </div>
        )}

        {proof && (
          <div className="space-y-4 text-sm">
            <div
              className={`rounded-lg border p-4 ${
                proof.signature_valid
                  ? "border-electric-emerald/40 bg-electric-emerald/10 text-electric-emerald"
                  : "border-warm-copper/40 bg-warm-copper/10 text-warm-copper"
              }`}
            >
              <p className="font-bold flex items-center gap-2">
                {proof.signature_valid ? (
                  <>
                    <ShieldCheck size={16} /> Valid signature
                  </>
                ) : (
                  <>
                    <ShieldAlert size={16} /> Invalid signature
                  </>
                )}
              </p>
              <p className="text-xs mt-1 text-white-text">
                Algorithm: {proof.algorithm} · Proof ID:{" "}
                <span className="font-mono">{proof.id}</span>
              </p>
            </div>

            <div>
              <h2 className="text-[11px] text-soft-glass uppercase tracking-wider mb-2 flex items-center gap-1">
                <FileText size={12} /> Signed statement
              </h2>
              <pre className="bg-midnight border border-white/10 rounded-md p-3 text-[11px] text-soft-glass overflow-auto">
                {JSON.stringify(proof.statement, null, 2)}
              </pre>
            </div>

            <div>
              <h2 className="text-[11px] text-soft-glass uppercase tracking-wider mb-1 flex items-center gap-1">
                <KeyRound size={12} /> Signature
              </h2>
              <code className="block text-[10px] font-mono text-soft-glass break-all">
                {proof.signature}
              </code>
            </div>

            <div>
              <h2 className="text-[11px] text-soft-glass uppercase tracking-wider mb-1 flex items-center gap-1">
                <KeyRound size={12} /> Public key
              </h2>
              <code className="block text-[10px] font-mono text-soft-glass break-all">
                {proof.public_key}
              </code>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}