import { Link } from 'react-router-dom'
import { ActionLink, PageActions, PageHeader, Panel, Status } from '../components/AdminUi'
import { useResource } from '../lib/useResource'

const resources = [
  ['Registered hotels', '/hotels', '/admin/hotels'],
  ['Emission factors', '/factors', '/factors'],
  ['Peer groups', '/peer-groups', '/peer-groups'],
  ['Audit events', '/audit', '/audit/page?limit=1'],
  ['Registration reminders', '/reminders', '/admin/reminders'],
]

function Metric({ label, to, path }) {
  const { data, error, loading } = useResource(path)
  return (
    <Link className="panel metric" to={to}>
      <span>{label}</span>
      <strong>{loading ? '…' : error ? '—' : (data.total ?? data.length)}</strong>
      <small>{error ? 'Unavailable' : 'View records'} <span aria-hidden="true">↗</span></small>
    </Link>
  )
}

export default function Dashboard() {
  const health = useResource('/health')
  const monitoring = useResource('/ops/metrics')
  const status = (key) => health.loading ? 'Checking…' : health.data?.[key] === 'ok' ? 'Online' : 'Unavailable'

  return (
    <>
      <PageHeader title="Admin overview" description="Manage hotel records, emission factors, and peer groups.">
        <PageActions>
          <ActionLink primary to="/factors?view=calculate">Calculate emissions</ActionLink>
          <ActionLink to="/classifier">Smart classifier</ActionLink>
          <ActionLink to="/hotels?view=new">+ Register hotel</ActionLink>
          <button onClick={() => { health.reload(); monitoring.reload() }}>Refresh status</button>
        </PageActions>
      </PageHeader>
      <div className="metric-grid">
        {resources.map(([label, to, path]) => <Metric key={path} label={label} to={to} path={path} />)}
      </div>
      <Panel title="System health">
        <dl className="health-list">
          {[['Backend API', 'status'], ['PostgreSQL database', 'database']].map(([label, key]) => (
            <div key={key}><dt>{label}</dt><dd><Status warning={status(key) === 'Unavailable'}>{status(key)}</Status></dd></div>
          ))}
        </dl>
      </Panel>
      <Panel title="API monitoring">
        {monitoring.loading ? <p role="status">Loading metrics…</p>
          : monitoring.error ? <p className="error" role="alert">{monitoring.error}</p>
          : (
            <dl className="health-list">
              {[
                ['Requests since restart', monitoring.data.requests],
                ['Client errors (4xx)', monitoring.data.client_errors],
                ['Server errors (5xx)', monitoring.data.server_errors],
                ['p95 response time (recent requests)', monitoring.data.p95_response_ms === null ? '—' : `${monitoring.data.p95_response_ms} ms`],
                ['Recent response samples', monitoring.data.sample_count],
                ['Uptime', `${monitoring.data.uptime_seconds} s`],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          )}
      </Panel>
    </>
  )
}
