import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import Dashboard from './pages/Dashboard'
import Hotels from './pages/Hotels'
import Factors from './pages/Factors'
import PeerGroups from './pages/PeerGroups'
import AuditLogs from './pages/AuditLogs'

export default function App() {
  return (
    <BrowserRouter>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="shell">
        <Sidebar />
        <main id="main-content" tabIndex={-1}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/hotels" element={<Hotels />} />
            <Route path="/factors" element={<Factors />} />
            <Route path="/peer-groups" element={<PeerGroups />} />
            <Route path="/audit" element={<AuditLogs />} />
            <Route path="*" element={<h1>Page not found</h1>} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}
