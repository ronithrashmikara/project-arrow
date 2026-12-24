import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

const API = "http://127.0.0.1:8001";

export default function PublicVerify() {
  const { id } = useParams();
  const [proof, setProof] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`${API}/public/proof/${id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject("Proof not found")))
      .then(setProof)
      .catch((e) => setError(String(e)));
  }, [id]);

  if (error) {
    return <div style={{ padding: 24, fontFamily: "sans-serif" }}>❌ {error}</div>;
  }
  if (!proof) {
    return <div style={{ padding: 24, fontFamily: "sans-serif" }}>Loading proof...</div>;
  }

  return (
    <div style={{ padding: 24, fontFamily: "sans-serif", maxWidth: 700 }}>
      <h1>Public Evidence Proof</h1>
      <p>
        <strong>Status:</strong>{" "}
        {proof.signature_valid ? "✅ Valid signature" : "❌ Invalid signature"}
      </p>
      <p><strong>ID:</strong> {proof.id}</p>
      <p><strong>Algorithm:</strong> {proof.algorithm}</p>
      <pre style={{ background: "#f5f5f5", padding: 12, overflow: "auto" }}>
        {JSON.stringify(proof.statement, null, 2)}
      </pre>
      <p><strong>Signature:</strong></p>
      <code style={{ wordBreak: "break-all" }}>{proof.signature}</code>
      <p><strong>Public key:</strong></p>
      <code style={{ wordBreak: "break-all" }}>{proof.public_key}</code>
    </div>
  );
}