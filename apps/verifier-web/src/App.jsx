import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import DashboardLayout from "./layouts/DashboardLayout";
import VerifierDashboard from "./pages/verifier/VerifierDashboard";
import Leaderboard from "./pages/verifier/Leaderboard";
import Badges from "./pages/verifier/Badges";
import CertificationChecklist from "./pages/verifier/CertificationChecklist";
import History from "./pages/verifier/History";
import EvidenceCheck from "./pages/verifier/EvidenceCheck";
import ResearchRequests from "./pages/verifier/ResearchRequests";
import PublicVerify from "./pages/verifier/PublicVerify";
import { VerifierProvider } from "./context/VerifierContext";

export default function App() {
  return (
    <VerifierProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/verifier/queue" replace />} />

          {/* Public verification portal (Deliverable 7 — no login) */}
          <Route path="/public/proof/:id" element={<PublicVerify />} />

          <Route path="/verifier" element={<DashboardLayout />}>
            <Route path="queue" element={<VerifierDashboard />} />
            <Route path="evidence" element={<EvidenceCheck />} />
            <Route path="leaderboard" element={<Leaderboard />} />
            <Route path="badges" element={<Badges />} />
            <Route path="checklist" element={<CertificationChecklist />} />
            <Route path="research" element={<ResearchRequests />} />
            <Route path="history" element={<History />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </VerifierProvider>
  );
}