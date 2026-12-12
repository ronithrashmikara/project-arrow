import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import '../../shared/arrow-theme.css'

type Month = {
  id: string | number
  period: string
  scope1_kg: number
  scope2_kg: number
  scope3_kg: number
  total_kg: number
  guest_nights: number
  status: string
}
type Overview = {
  hotel: { id: string; name: string }
  year: number
  totals: {
    scope1_kg: number
    scope2_kg: number
    scope3_kg: number
    total_kg: number
    guest_nights: number
    kg_per_guest_night: number
  }
  months: Month[]
  budget: { annual_kg: number }
  demo: boolean
}
type Forecast = {
  method: string
  limitations: unknown
  points: {
    period: string
    predicted_kg: number
    lower_kg: number
    upper_kg: number
  }[]
  evaluation: {
    model_mape: number
    baseline_mape: number
    lightgbm_mape?: number | null
    candidate_status?: string
  }
  training_data: string
}
type Scenario = {
  baseline_kg: number
  projected_kg: number
  avoided_kg: number
  reduction_pct: number
  payback_years: number | null
}
type Receipt = {
  receipt_id: string
  period: string
  guest_nights: number
  kg_co2e: number
  method: string
  verification_url: null
  demo: boolean
}
const fmt = (n: number, digits = 0) =>
  Number.isFinite(n)
    ? n.toLocaleString('en-US', { maximumFractionDigits: digits })
    : 'Unavailable'
const text = (v: unknown): string =>
  typeof v === 'string' ? v : (JSON.stringify(v) ?? 'Not supplied')
async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(
      `Request failed (${response.status}): ${detail.slice(0, 240)}`,
    )
  }
  return response.json()
}
function useResource<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function reload() {
    setLoading(true)
    setError('')
    try {
      setData(await api<T>(path))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to connect')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void reload()
  }, [path])
  return { data, error, loading, reload }
}
function ResourceState({
  resource,
}: {
  resource: { loading: boolean; error: string; reload: () => void }
}) {
  return (
    <>
      {resource.loading && <p role="status">Connecting to local API…</p>}
      {resource.error && (
        <div className="error" role="alert">
          <p>{resource.error}</p>
          <button onClick={resource.reload}>Try again</button>
        </div>
      )}
    </>
  )
}
function App() {
  const overview = useResource<Overview>('/owner/overview?year=2026')
  const forecast = useResource<Forecast>('/owner/forecast')
  const audit = useResource<unknown[]>('/owner/audit')
  const jobs = useResource<unknown[]>('/owner/jobs')
  const health = useResource<unknown>('/health')
  const inFlight = useRef(false)
  const [section, setSection] = useState(() => {
    const initial = window.location.hash.slice(1)
    return [
      'overview',
      'forecast',
      'scenario',
      'governance',
      'reports',
      'audit',
    ].includes(initial)
      ? initial
      : 'overview'
  })
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [retry, setRetry] = useState<(() => void) | null>(null)
  const [scenario, setScenario] = useState<Scenario>()
  const [receipt, setReceipt] = useState<Receipt>()
  const [budget, setBudget] = useState('')
  const [signer, setSigner] = useState('')
  const [month, setMonth] = useState('')
  const versions = useResource<unknown[]>('/owner/versions')
  const [target, setTarget] = useState(() =>
    Number(localStorage.getItem('arrow-target') ?? 25),
  )
  const [future, setFuture] = useState(false)
  const [preset, setPreset] = useState(0)
  const plans = [
    ['Custom', 0, 0, 0, 0, 0],
    ['LED retrofit', 15, 0, 0, 900000, 225000],
    ['Solar + heat recovery', 25, 12, 0, 3200000, 640000],
    ['Whole property', 15, 10, 5, 1000000, 200000],
  ]
  useEffect(() => {
    setNotice('')
    setFailure('')
    window.scrollTo(0, 0)
  }, [section])
  const d = overview.data
  useEffect(() => {
    const change = () =>
      setSection(
        [
          'overview',
          'forecast',
          'scenario',
          'governance',
          'reports',
          'audit',
        ].includes(window.location.hash.slice(1))
          ? window.location.hash.slice(1)
          : 'overview',
      )
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    if (d) {
      setBudget(String(d.budget.annual_kg))
      setMonth((current) => current || String(d.months[0]?.id ?? ''))
    }
  }, [d])
  async function perform(key: string, task: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(key)
    setFailure('')
    setNotice('')
    setRetry(null)
    try {
      await task()
      await audit.reload()
    } catch (e) {
      setNotice('')
      setFailure(e instanceof Error ? e.message : 'Request failed')
      setRetry(() => () => void perform(key, task))
    } finally {
      inFlight.current = false
      setBusy('')
    }
  }
  const sections = [
    ['overview', 'Overview'],
    ['forecast', 'Forecast & models'],
    ['scenario', 'What-if savings'],
    ['governance', 'Budget & sign-off'],
    ['reports', 'Reports & receipts'],
    ['audit', 'Audit trail'],
  ]
  return (
    <div className="shell">
      <aside>
        <a
          className="brand"
          href="#overview"
          onClick={() => setSection('overview')}
        >
          <img className="brand-mark" src="/arrow-mark.png" alt="" /> Project
          Arrow
        </a>
        <p className="eyebrow">Property management</p>
        <nav aria-label="Main navigation">
          {sections.map(([id, label], i) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => setSection(id)}
            >
              <NavIcon index={i} />
              {label}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="demo">LOCAL DEMO</span>
          <p>Owner / General Manager</p>
          <small>
            <a href="http://127.0.0.1:5173/">← All workspaces</a>
            <br />
            Reporting year 2026
          </small>
        </div>
      </aside>
      <main>
        <header>
          <div>
            <p className="eyebrow">Operations · 12 / 12 / 26</p>
            <h1>{sections.find(([id]) => id === section)?.[1]}</h1>
            <p className="subtitle">
              {d?.hotel.name ?? 'Property command centre'} <span> / </span>{' '}
              Reporting year 2026
            </p>
          </div>
          <div className="header-status">
            <span className="demo">LOCAL DEMO</span>
            <span className={health.error ? 'offline' : 'connection'}>
              {health.loading
                ? 'Checking API'
                : health.error
                  ? 'API unavailable'
                  : 'API connected'}
            </span>
            <button
              className="quiet"
              onClick={() => void health.reload()}
              aria-label="Retry API health check"
            >
              Check connection
            </button>
          </div>
        </header>
        <div className="demo-banner">
          <strong>2026 preview</strong>
          <span>Synthetic data · Local sign-offs · Unverified estimates</span>
        </div>
        {failure && (
          <div className="error" role="alert">
            {failure}{' '}
            <button disabled={!!busy} onClick={() => retry?.()}>
              Try again
            </button>
          </div>
        )}
        {notice && (
          <div className="success" role="status">
            {notice}
          </div>
        )}
        {section === 'overview' && (
          <>
            <ResourceState resource={overview} />
            {d && (
              <>
                <div className="section-heading">
                  <h2>Annual summary</h2>
                  <span className="pill">
                    Private rank ·{' '}
                    {1 +
                      [
                        9.8, 11.2, 12.8, 13.1, 14.2, 14.8, 15, 16.7, 17.1, 19,
                        22,
                      ].filter((v) => v < d.totals.kg_per_guest_night)
                        .length}{' '}
                    / 12 · Synthetic peers by kg per guest-night
                  </span>
                </div>
                <div className="metrics">
                  <Metric
                    label="Total emissions"
                    value={fmt(d.totals.total_kg / 1000, 2)}
                    unit="tCO₂e"
                    note="All reported scopes"
                  />
                  <Metric
                    label="Carbon intensity"
                    value={fmt(d.totals.kg_per_guest_night, 2)}
                    unit="kg / guest-night"
                    note={`${fmt(d.totals.guest_nights)} guest-nights`}
                  />
                  <Metric
                    label="Annual carbon budget"
                    value={fmt(d.budget.annual_kg / 1000, 2)}
                    unit="tCO₂e"
                    note={`${d.budget.annual_kg > 0 ? fmt((d.totals.total_kg / d.budget.annual_kg) * 100, 1) + '% used' : 'No positive budget set'}`}
                  />
                </div>
                <section className="panel">
                  <div className="section-heading">
                    <div>
                      <p className="eyebrow">2026 inventory</p>
                      <h2>Monthly emissions</h2>
                    </div>
                    <span className="muted">Monthly · kg CO₂e</span>
                  </div>
                  <MonthlyChart months={d.months} />
                  <div className="legend">
                    {[
                      'Scope 1 · Direct',
                      'Scope 2 · Electricity',
                      'Scope 3 · Value chain',
                    ].map((x, i) => (
                      <span key={x}>
                        <i className={`scope s${i}`} />
                        {x}
                      </span>
                    ))}
                  </div>
                </section>
                <div className="scope-grid">
                  {[
                    d.totals.scope1_kg,
                    d.totals.scope2_kg,
                    d.totals.scope3_kg,
                  ].map((v, i) => (
                    <div className="panel" key={i}>
                      <span className="eyebrow">SCOPE {i + 1}</span>
                      <h2>
                        {fmt(v)} <small>kg CO₂e</small>
                      </h2>
                      <p className="muted">
                        {
                          [
                            'Direct fuel and on-site sources',
                            'Purchased electricity',
                            'Reported value-chain activities',
                          ][i]
                        }
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {section === 'forecast' && (
          <>
            <ResourceState resource={forecast} />
            {forecast.data && (
              <section className="panel">
                <p className="eyebrow">Forecast evaluation</p>
                <h2>12-month forecast</h2>
                <p>Method: {forecast.data.method}</p>
                <details>
                  <summary>Forecast assumptions and limitations</summary>
                  {text(forecast.data.limitations)}
                </details>
                <p className="pill">
                  Training data: {forecast.data.training_data}
                </p>
                <p className="muted">
                  {forecast.data.evaluation.candidate_status ??
                    'See selected forecast method above.'}
                  {forecast.data.evaluation.lightgbm_mape != null
                    ? ` · LightGBM candidate MAPE: ${fmt(forecast.data.evaluation.lightgbm_mape, 2)}%`
                    : ''}
                </p>
                <ForecastChart data={forecast.data} />
                <div className="metrics two">
                  <Metric
                    label="Selected forecast MAPE"
                    value={fmt(forecast.data.evaluation.model_mape, 2)}
                    unit="%"
                    note="Lower is better; demo evaluation only"
                  />
                  <Metric
                    label="Baseline MAPE"
                    value={fmt(forecast.data.evaluation.baseline_mape, 2)}
                    unit="%"
                    note="Same-month previous-year baseline"
                  />
                </div>
              </section>
            )}
            <section className="panel">
              <div className="section-heading">
                <div>
                  <h2>Retraining jobs</h2>
                  <p className="muted">
                    Daily UTC evaluation · New results appear automatically
                    after manual training.
                  </p>
                </div>
                <button
                  id="retrain"
                  disabled={!!busy}
                  onClick={() =>
                    void perform('retrain', async () => {
                      const job = await api<{ id: unknown; status: unknown }>(
                        '/owner/jobs/retrain',
                        'POST',
                      )
                      for (let i = 0; i < 60; i++) {
                        await new Promise((resolve) => setTimeout(resolve, 500))
                        const current = (
                          await api<{ id: string; status: string }[]>(
                            '/owner/jobs',
                          )
                        ).find((x) => x.id === job.id)
                        if (
                          current?.status === 'completed' ||
                          current?.status === 'failed'
                        ) {
                          await Promise.all([
                            jobs.reload(),
                            versions.reload(),
                            forecast.reload(),
                          ])
                          setNotice('Model evaluation ' + current.status)
                          return
                        }
                      }
                      await jobs.reload()
                      setNotice(
                        'Evaluation still pending. Refresh jobs for status.',
                      )
                    })
                  }
                >
                  {busy === 'retrain' ? 'Submitting…' : 'Train & evaluate'}
                </button>
              </div>
              <button className="quiet" onClick={() => void jobs.reload()}>
                Refresh jobs
              </button>
              <ResourceState resource={jobs} />
              <h3>Recent model versions</h3>
              <Records data={versions.data} empty="No evaluations" />
              <h3>Job history</h3>
              <Records
                data={jobs.data?.slice().reverse()}
                empty="No retraining jobs yet."
              />
            </section>
          </>
        )}
        {section === 'scenario' && (
          <section className="panel">
            <p className="eyebrow">Scenario planning</p>
            <h2>Model a reduction</h2>
            <p className="muted">
              Enter expected reductions and costs to compare with the current
              annual inventory.
            </p>
            <div className="actions">
              {plans.map(([name], i) => (
                <button
                  key={name}
                  className={preset === i ? '' : 'secondary'}
                  onClick={() => {
                    setPreset(i)
                    setScenario(undefined)
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={future}
                onChange={(e) => {
                  setFuture(e.target.checked)
                  setScenario(undefined)
                }}
              />{' '}
              Use 2027 forecast with 2026 scope shares
            </label>
            <form
              key={preset}
              onChange={() => setScenario(undefined)}
              id="scenario-form"
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const body = Object.fromEntries(
                  [...f.entries()].map(([k, v]) => [k, Number(v)]),
                )
                void perform('scenario', async () => {
                  setScenario(undefined)
                  setScenario(
                    await api<Scenario>('/owner/scenario', 'POST', {
                      ...body,
                      use_forecast: future,
                    }),
                  )
                })
              }}
            >
              <div className="form-grid">
                {[
                  [
                    'electricity_reduction_pct',
                    'Electricity reduction (%)',
                    0,
                    100,
                  ],
                  ['fuel_reduction_pct', 'Fuel reduction (%)', 0, 100],
                  ['scope3_reduction_pct', 'Scope 3 reduction (%)', 0, 100],
                  ['investment_lkr', 'Initial investment (LKR)', 0, undefined],
                  [
                    'annual_savings_lkr',
                    'Annual financial savings (LKR)',
                    0,
                    undefined,
                  ],
                ].map(([name, label, min, max], index) => (
                  <label key={name}>
                    {label}
                    <input
                      id={String(name)}
                      name={String(name)}
                      type="number"
                      min={min}
                      max={max}
                      step="0.01"
                      defaultValue={plans[preset][index + 1]}
                      required
                    />
                  </label>
                ))}
              </div>
              <button disabled={!!busy}>
                {busy === 'scenario' ? 'Calculating…' : 'Calculate scenario'}
              </button>
            </form>
            {scenario && (
              <div data-testid="scenario-result" className="result">
                <h3>
                  {future ? '2027 forecast' : '2026 inventory'} ·{' '}
                  {fmt(scenario.avoided_kg / 1000, 2)} tCO₂e avoided
                </h3>
                <progress max={100} value={scenario.reduction_pct} />
                <dl>
                  {Object.entries(scenario).map(([k, v]) => (
                    <div key={k}>
                      <dt>{scenarioLabels[k] ?? k.replaceAll('_', ' ')}</dt>
                      <dd>
                        {v === null ? 'Not available / no payback' : fmt(v, 2)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="muted">
                  Planning scenario only. Savings are not verified outcomes.
                  Emissions in kg CO₂e, payback in years.
                </p>
              </div>
            )}
          </section>
        )}
        {section === 'governance' && (
          <>
            <ResourceState resource={overview} />
            <div className="split">
              <section className="panel">
                <p className="eyebrow">Planning</p>
                <h2>Annual carbon budget</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void perform('budget', async () => {
                      const result = await api<{ annual_kg: number }>(
                        '/owner/budget',
                        'PUT',
                        { annual_kg: Number(budget) },
                      )
                      setNotice(
                        `API saved annual budget: ${fmt(result.annual_kg)} kg CO₂e`,
                      )
                      await overview.reload()
                    })
                  }}
                >
                  <label htmlFor="annual-budget">Annual budget (kg CO₂e)</label>
                  <input
                    id="annual-budget"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                  />
                  <button disabled={!!busy || !d}>
                    {busy === 'budget' ? 'Saving…' : 'Save budget'}
                  </button>
                </form>
                {d && (
                  <>
                    <h3>2030 reduction target · {target}%</h3>
                    <input
                      aria-label="2030 reduction target"
                      type="range"
                      min="0"
                      max="100"
                      value={target}
                      onChange={(e) => {
                        setTarget(+e.target.value)
                        localStorage.setItem('arrow-target', e.target.value)
                      }}
                    />
                    <p className="muted">
                      Annual limits from the saved budget · stored on this
                      browser
                    </p>
                    {[0, 1, 2, 3, 4].map((i) => (
                      <p key={i}>
                        {2026 + i} ·{' '}
                        {fmt(
                          (d.budget.annual_kg * (1 - (target * i) / 400)) /
                            1000,
                          2,
                        )}{' '}
                        tCO₂e
                        <progress max={100} value={100 - (target * i) / 4} />
                      </p>
                    ))}
                  </>
                )}
              </section>
              <section className="panel">
                <p className="eyebrow">Monthly approval</p>
                <h2>Monthly sign-off</h2>
                <p className="muted">
                  The signer below is a self-declared local demo name, not an
                  authenticated identity or legal approval.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void perform('signoff', async () => {
                      const result = await api<Month>(
                        `/owner/months/${encodeURIComponent(month)}/sign-off`,
                        'POST',
                        { signer_name: signer.trim() },
                      )
                      setNotice(
                        `API recorded ${result.period}: ${result.status}`,
                      )
                      await overview.reload()
                    })
                  }}
                >
                  <label htmlFor="signoff-month">Reporting month</label>
                  <select
                    id="signoff-month"
                    required
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                  >
                    {d?.months.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.period} · {m.status}
                      </option>
                    ))}
                  </select>
                  <label htmlFor="signer-name">Local demo signer name</label>
                  <input
                    id="signer-name"
                    required
                    maxLength={100}
                    value={signer}
                    onChange={(e) => setSigner(e.target.value)}
                  />
                  <label className="check">
                    <input type="checkbox" required id="signoff-ack" /> I
                    understand this is a local demo record, not authenticated
                    approval.
                  </label>
                  <button
                    disabled={
                      !!busy ||
                      !month ||
                      !signer.trim() ||
                      d?.months.find((m) => String(m.id) === month)?.status ===
                        'signed_off'
                    }
                  >
                    {busy === 'signoff' ? 'Recording…' : 'Record demo sign-off'}
                  </button>
                </form>
              </section>
            </div>
          </>
        )}
        {section === 'reports' && (
          <>
            <section className="panel">
              <p className="eyebrow">Exports</p>
              <h2>Annual reporting pack</h2>
              <p className="muted">
                2026 local demonstration report. Downloads are served directly
                by the backend.
              </p>
              <div className="actions">
                <a
                  id="download-report"
                  className="button"
                  href="/api/owner/report?year=2026"
                  download="arrow-2026.html"
                >
                  Download HTML report ↗
                </a>
                <a
                  id="download-pdf"
                  className="button secondary"
                  href="/api/owner/report.pdf?year=2026"
                  download="arrow-2026.pdf"
                >
                  Download PDF ↓
                </a>
                <a
                  id="download-csv"
                  className="button secondary"
                  href="/api/owner/report.csv?year=2026"
                  download="arrow-2026.csv"
                >
                  Download CSV ↓
                </a>
              </div>
            </section>
            <section className="panel">
              <h2>Guest carbon receipt</h2>
              <p className="muted">
                An allocation estimate for a stay, not a verified offset or
                certification.
              </p>
              <form
                id="receipt-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget)
                  void perform('receipt', async () =>
                    setReceipt(
                      await api<Receipt>('/owner/guest-receipt', 'POST', {
                        guest_nights: Number(f.get('guest_nights')),
                        period: f.get('period'),
                      }),
                    ),
                  )
                }}
              >
                <div className="form-grid">
                  <label>
                    Guest-nights
                    <input
                      id="guest-nights"
                      name="guest_nights"
                      type="number"
                      min="1"
                      step="1"
                      defaultValue="2"
                      required
                    />
                  </label>
                  <label>
                    Reporting period
                    <input
                      id="receipt-period"
                      name="period"
                      type="month"
                      min="2026-01"
                      max="2026-12"
                      defaultValue="2026-10"
                      required
                    />
                  </label>
                </div>
                <button disabled={!!busy}>
                  {busy === 'receipt' ? 'Generating…' : 'Generate demo receipt'}
                </button>
              </form>
              {receipt && (
                <div className="result" data-testid="guest-receipt">
                  <span className="demo">LOCAL DEMO RECEIPT</span>
                  <img
                    width="156"
                    height="156"
                    src={'/api/owner/receipts/' + receipt.receipt_id + '.svg'}
                    alt="QR containing this demo allocation"
                  />
                  <h3>{receipt.receipt_id}</h3>
                  <button onClick={() => window.print()}>Print receipt</button>
                  <p>
                    {receipt.period} · {receipt.guest_nights} guest-nights
                  </p>
                  <h2>{fmt(receipt.kg_co2e, 2)} kg CO₂e</h2>
                  <p>Method: {receipt.method}</p>
                  <p>
                    No verification URL. This receipt is not independently
                    verified.
                  </p>
                </div>
              )}
            </section>
          </>
        )}
        {section === 'audit' && (
          <section className="panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Activity</p>
                <h2>Audit trail</h2>
              </div>
              <button onClick={() => void audit.reload()}>
                Refresh audit trail
              </button>
            </div>
            <ResourceState resource={audit} />
            <Records
              data={audit.data?.slice().reverse()}
              empty="No audit events recorded yet."
            />
          </section>
        )}
        <footer>
          Arrow · Owner workspace{' '}
          <span>Local demo · kg CO₂e unless stated otherwise</span>
        </footer>
      </main>
    </div>
  )
}
const scenarioLabels: Record<string, string> = {
  baseline_kg: 'Current emissions (kg CO₂e)',
  projected_kg: 'Projected emissions (kg CO₂e)',
  avoided_kg: 'Avoided emissions (kg CO₂e)',
  reduction_pct: 'Reduction (%)',
  payback_years: 'Payback (years)',
}
function NavIcon({ index }: { index: number }) {
  const paths = [
    'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    'M3 17l6-7 5 4 7-10 M3 21h18',
    'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
    'M8 3h8v3H8z M6 5H4v16h16V5h-2 M8 12l3 3 5-5',
    'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7',
    'M5 6h16 M5 12h16 M5 18h16 M2 6h.01 M2 12h.01 M2 18h.01',
  ]
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[index]} />
    </svg>
  )
}
function Metric({
  label,
  value,
  unit,
  note,
}: {
  label: string
  value: string
  unit: string
  note: string
}) {
  return (
    <article className="metric">
      <p>{label}</p>
      <div className="metric-number">
        {value} <small>{unit}</small>
      </div>
      <span className="muted">{note}</span>
    </article>
  )
}
function MonthlyChart({ months }: { months: Month[] }) {
  const max = Math.max(...months.map((m) => m.total_kg), 1)
  return months.length ? (
    <div className="chart-scroll">
      <svg
        role="img"
        aria-labelledby="monthly-title"
        viewBox={`0 0 ${Math.max(760, months.length * 78)} 290`}
      >
        <title id="monthly-title">
          Monthly emissions by scope in kilograms CO₂e. Total values labelled
          above each bar.
        </title>
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line
              x1="55"
              x2={Math.max(750, months.length * 78 - 10)}
              y1={235 - v * 180}
              y2={235 - v * 180}
              stroke="#e2e6df"
            />
            <text x="2" y={239 - v * 180} fontSize="11">
              {fmt(max * v)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          let y = 235
          return (
            <g key={m.id}>
              {[m.scope1_kg, m.scope2_kg, m.scope3_kg].map((v, j) => {
                const h = (v / max) * 180
                y -= h
                return (
                  <rect
                    key={j}
                    x={
                      65 +
                      (i * (Math.max(760, months.length * 78) - 75)) /
                        months.length
                    }
                    y={y}
                    width="32"
                    height={h}
                    fill={['#21685b', '#7b9eac', '#c5b58a'][j]}
                  >
                    <title>
                      {m.period}, Scope {j + 1}: {fmt(v)} kg CO₂e
                    </title>
                  </rect>
                )
              })}
              <text
                x={
                  81 +
                  (i * (Math.max(760, months.length * 78) - 75)) / months.length
                }
                y={y - 9}
                textAnchor="middle"
                fontSize="11"
              >
                {fmt(m.total_kg)}
              </text>
              <text
                x={
                  81 +
                  (i * (Math.max(760, months.length * 78) - 75)) / months.length
                }
                y="260"
                textAnchor="middle"
                fontSize="11"
              >
                {[
                  'Jan',
                  'Feb',
                  'Mar',
                  'Apr',
                  'May',
                  'Jun',
                  'Jul',
                  'Aug',
                  'Sep',
                  'Oct',
                  'Nov',
                  'Dec',
                ][Number(m.period.slice(5)) - 1] ?? m.period}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  ) : (
    <p>No monthly emissions available.</p>
  )
}
function ForecastChart({ data }: { data: Forecast }) {
  const max = Math.max(...data.points.map((p) => p.upper_kg), 1)
  return (
    <>
      <div className="chart-scroll">
        <svg role="img" aria-labelledby="forecast-title" viewBox="0 0 800 260">
          <title id="forecast-title">
            Predicted monthly emissions with lower and upper estimates, kg CO₂e
          </title>
          <line x1="45" x2="780" y1="210" y2="210" stroke="#cbd7b0" />
          {data.points.map((p, i) => {
            const x = 65 + (i * 690) / Math.max(data.points.length - 1, 1)
            return (
              <g key={p.period}>
                <line
                  x1={x}
                  x2={x}
                  y1={210 - (p.lower_kg / max) * 165}
                  y2={210 - (p.upper_kg / max) * 165}
                  stroke="#9bb79e"
                  strokeWidth="8"
                />
                <circle
                  cx={x}
                  cy={210 - (p.predicted_kg / max) * 165}
                  r="5"
                  fill="#244c3e"
                />
                <text
                  x={x}
                  y={195 - (p.upper_kg / max) * 165}
                  textAnchor="middle"
                  fontSize="12"
                >
                  {fmt(p.predicted_kg)}
                </text>
                <text x={x} y="238" textAnchor="middle" fontSize="11">
                  {p.period}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
      <p className="muted">
        ● Predicted kg CO₂e · Vertical bands show API lower / upper estimates.
      </p>
      <details>
        <summary>Prediction values and ranges</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Period</th>
                <th>Predicted kg</th>
                <th>Lower kg</th>
                <th>Upper kg</th>
              </tr>
            </thead>
            <tbody>
              {data.points.map((p) => (
                <tr key={p.period}>
                  <td>{p.period}</td>
                  <td>{fmt(p.predicted_kg, 2)}</td>
                  <td>{fmt(p.lower_kg, 2)}</td>
                  <td>{fmt(p.upper_kg, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
function Records({
  data,
  empty,
}: {
  data: unknown[] | undefined
  empty: string
}) {
  if (!data) return null
  if (!Array.isArray(data))
    return <p className="error">Unexpected API list response.</p>
  return data.length ? (
    <ol className="records">
      {data.map((item, i) => (
        <li key={i}>
          {item && typeof item === 'object' ? (
            <dl>
              {Object.entries(item).map(([key, value]) => (
                <div key={key}>
                  <dt>{key.replaceAll('_', ' ')}</dt>
                  <dd>{text(value)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            text(item)
          )}
        </li>
      ))}
    </ol>
  ) : (
    <p className="muted">{empty}</p>
  )
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
