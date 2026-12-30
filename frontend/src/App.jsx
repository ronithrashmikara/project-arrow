import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import Dashboard from './pages/Dashboard'
import Hotels from './pages/Hotels'
import Factors from './pages/Factors'
import PeerGroups from './pages/PeerGroups'
import AuditLogs from './pages/AuditLogs'
import Reminders from './pages/Reminders'
import Users from './pages/Users'
import AuthGate from './components/AuthGate'
import ReminderNotifications from './components/ReminderNotifications'
import Classifier from './pages/Classifier'

export default function App() {
  return (
    <BrowserRouter>
      <AuthGate>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <ReminderNotifications />
        <div className="shell">
          <Sidebar />
          <main id="main-content" tabIndex={-1}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/hotels" element={<Hotels />} />
              <Route path="/factors" element={<Factors />} />
              <Route path="/classifier" element={<Classifier />} />
              <Route path="/peer-groups" element={<PeerGroups />} />
              <Route path="/audit" element={<AuditLogs />} />
              <Route path="/reminders" element={<Reminders />} />
              <Route path="/users" element={<Users />} />
              <Route path="*" element={<h1>Page not found</h1>} />
            </Routes>
          </main>
        </div>
      </AuthGate>
    </BrowserRouter>
  )
}
