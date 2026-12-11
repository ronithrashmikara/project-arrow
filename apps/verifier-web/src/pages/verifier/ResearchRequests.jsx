import React, { useState } from "react";
import { CheckCircle2, XCircle, Clock, FileText, X, Check, AlertTriangle, Mail, Building2, Globe, User } from "lucide-react";

const INITIAL_REQUESTS = [
  {
    id: 1,
    name: "Dr. Anura Perera",
    email: "anura.perera@peradeniya.ac.lk",
    institution: "University of Peradeniya",
    projectTitle: "Hotel Energy Consumption Patterns in Kandy",
    purpose: "To study seasonal variations in hotel energy consumption across the Kandy district, focusing on how renewable energy adoption has impacted overall carbon footprints between 2024 and 2026. This data will inform a peer-reviewed study on sustainable hospitality.",
    datasets: ["District aggregates", "Category statistics", "Seasonality series"],
    showEmail: true,
    publicTitle: "Kandy Hotel Energy Study 2024–2026",
    publicDescription: "A study of seasonal energy trends across hotels in Kandy district to identify sustainable practices.",
    date: "2026-12-10",
    status: "Pending",
  },
  {
    id: 2,
    name: "Ms. Nimali Silva",
    email: "nimali@sliit.lk",
    institution: "SLIIT",
    projectTitle: "Carbon Footprint Reduction in Sri Lankan Hotels",
    purpose: "Data analysis for a Master's thesis exploring how Sri Lankan hotels can reduce emissions by 30% within 5 years through operational changes and renewable adoption.",
    datasets: ["Category statistics", "Seasonality series"],
    showEmail: false,
    publicTitle: "30% Reduction Roadmap",
    publicDescription: "Research on feasible strategies for Sri Lankan hotels to reduce emissions by 30% by 2031.",
    date: "2026-12-09",
    status: "Pending",
  },
  {
    id: 3,
    name: "Mr. Kasun Jayawardena",
    email: "kasun.j@env.gov.lk",
    institution: "Ministry of Environment",
    projectTitle: "Policy Drafting on Eco-Tourism Certifications",
    purpose: "Requesting historical emissions data to inform new sustainability legislation and certification criteria for eco-tourism operators.",
    datasets: ["District aggregates"],
    showEmail: true,
    publicTitle: "National Eco-Tourism Certification Framework",
    publicDescription: "Legislation research on certification standards for eco-tourism operators in Sri Lanka.",
    date: "2026-12-08",
    status: "Approved",
  },
];

const STATUS_STYLE = {
  Pending: "text-sunset-gold bg-sunset-gold/10 border-sunset-gold/20",
  Approved: "text-electric-emerald bg-electric-emerald/10 border-electric-emerald/20",
  Rejected: "text-warm-copper bg-warm-copper/10 border-warm-copper/20",
};

const ALL_DATASETS = ["District aggregates", "Category statistics", "Seasonality series"];

export default function ResearchRequests() {
  const [requests, setRequests] = useState(INITIAL_REQUESTS);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);

  const filtered = requests.filter(
    (req) =>
      req.name.toLowerCase().includes(search.toLowerCase()) ||
      req.institution.toLowerCase().includes(search.toLowerCase()) ||
      req.projectTitle.toLowerCase().includes(search.toLowerCase())
  );

  const handleAction = (id, newStatus) => {
    setRequests(requests.map((req) => (req.id === id ? { ...req, status: newStatus } : req)));
    setSelected(null);
  };

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white-text mb-1 flex items-center gap-2">
          <FileText className="text-electric-emerald" size={24} /> Research Data Access Requests
        </h2>
        <p className="text-soft-glass text-sm">
          Review and approve requests from researchers who want to access verified hotel data.
        </p>
      </div>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search by researcher, institution, or project title..."
        className="w-full bg-midnight border border-white/10 rounded-lg px-4 py-2 text-sm text-white-text focus:outline-none focus:border-electric-emerald placeholder-soft-glass/50"
      />

      <div className="glass-panel rounded-xl overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] text-soft-glass uppercase tracking-wider border-b border-white/10 bg-forest-shadow/50">
            <tr>
              <th className="p-4 font-medium">Researcher</th>
              <th className="p-4 font-medium">Institution</th>
              <th className="p-4 font-medium">Project</th>
              <th className="p-4 font-medium">Date</th>
              <th className="p-4 font-medium">Status</th>
              <th className="p-4 font-medium text-right">View</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((req) => (
              <tr
                key={req.id}
                onClick={() => setSelected(req)}
                className="border-b border-white/5 hover:bg-white/5 transition-colors text-xs cursor-pointer"
              >
                <td className="p-4 font-medium text-white-text text-sm">{req.name}</td>
                <td className="p-4 text-soft-glass">{req.institution}</td>
                <td className="p-4 text-soft-glass max-w-[200px] truncate">{req.projectTitle}</td>
                <td className="p-4 text-soft-glass">{req.date}</td>
                <td className="p-4">
                  <span className={`px-2.5 py-1 rounded-full text-[10px] border flex items-center gap-1 w-fit ${STATUS_STYLE[req.status]}`}>
                    {req.status === "Pending" && <Clock size={10} />}
                    {req.status === "Approved" && <CheckCircle2 size={10} />}
                    {req.status === "Rejected" && <XCircle size={10} />}
                    {req.status}
                  </span>
                </td>
                <td className="p-4 text-right">
                  <button
                    onClick={(e) => { e.stopPropagation(); setSelected(req); }}
                    className="px-2 py-1 rounded border border-white/10 text-[10px] text-soft-glass hover:text-electric-emerald hover:border-electric-emerald/30 transition"
                  >
                    View details
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-soft-glass">
                  No research requests found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-midnight/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="glass-panel w-full max-w-2xl rounded-xl p-6 shadow-2xl border border-white/20 my-8">
            
            {/* Header */}
            <div className="flex justify-between items-start mb-4 border-b border-white/10 pb-4">
              <div>
                <h3 className="text-lg font-bold text-white-text flex items-center gap-2">
                  <User size={18} className="text-electric-emerald" /> {selected.name}
                </h3>
                <p className="text-xs text-soft-glass flex items-center gap-1 mt-1">
                  <Mail size={12} /> {selected.email}
                </p>
                <p className="text-xs text-soft-glass flex items-center gap-1 mt-1">
                  <Building2 size={12} /> {selected.institution}
                </p>
              </div>
              <button onClick={() => setSelected(null)} className="text-soft-glass hover:text-white p-1">
                <X size={18} />
              </button>
            </div>

            {/* Project Title */}
            <div className="mb-4">
              <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-1">Project Title</h4>
              <p className="text-sm text-white-text font-medium">{selected.projectTitle}</p>
            </div>

            {/* Purpose */}
            <div className="mb-4">
              <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-1">Purpose of Research</h4>
              <p className="text-sm text-white-text leading-relaxed bg-midnight/40 border border-white/5 p-3 rounded-md">
                {selected.purpose}
              </p>
            </div>

            {/* Datasets */}
            <div className="mb-4">
              <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-2">Datasets Requested</h4>
              <div className="flex flex-wrap gap-2">
                {ALL_DATASETS.map((ds) => {
                  const isRequested = selected.datasets.includes(ds);
                  return (
                    <span
                      key={ds}
                      className={`px-3 py-1 rounded-full text-[11px] border ${
                        isRequested
                          ? "bg-electric-emerald/10 text-electric-emerald border-electric-emerald/30"
                          : "bg-white/5 text-soft-glass border-white/10 opacity-40"
                      }`}
                    >
                      {isRequested ? "✓ " : ""}{ds}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Public info */}
            <div className="mb-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-1">Public Title</h4>
                <p className="text-sm text-white-text">{selected.publicTitle}</p>
              </div>
              <div>
                <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-1">Show Email Publicly?</h4>
                <p className={`text-sm ${selected.showEmail ? "text-electric-emerald" : "text-warm-copper"}`}>
                  {selected.showEmail ? "Yes — visible on Research home" : "No — kept private"}
                </p>
              </div>
            </div>

            <div className="mb-6">
              <h4 className="text-[11px] text-soft-glass uppercase tracking-wider font-semibold mb-1">Public Description</h4>
              <p className="text-sm text-soft-glass leading-relaxed bg-midnight/40 border border-white/5 p-3 rounded-md">
                {selected.publicDescription}
              </p>
            </div>

            {/* Actions */}
            {selected.status === "Pending" ? (
              <div className="flex justify-end gap-3 border-t border-white/10 pt-4">
                <button
                  onClick={() => handleAction(selected.id, "Rejected")}
                  className="flex items-center gap-2 px-4 py-2 rounded-md border border-warm-copper/30 text-warm-copper text-xs font-medium hover:bg-warm-copper/10 transition"
                >
                  <AlertTriangle size={14} /> Reject Request
                </button>
                <button
                  onClick={() => handleAction(selected.id, "Approved")}
                  className="flex items-center gap-2 px-4 py-2 rounded-md bg-electric-emerald text-midnight font-bold text-xs hover:bg-luminous-mint transition"
                >
                  <Check size={14} /> Approve Request
                </button>
              </div>
            ) : (
              <div className="border-t border-white/10 pt-4 text-right">
                <span className={`text-xs px-3 py-1.5 rounded-full border ${STATUS_STYLE[selected.status]}`}>
                  {selected.status === "Approved" ? "✓ Request Approved" : "✗ Request Rejected"}
                </span>
              </div>
            )}

          </div>
        </div>
      )}
    </div>
  );
}