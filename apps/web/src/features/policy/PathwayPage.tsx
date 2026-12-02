import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { EmptyState, ErrorBox, Footnote, KpiCard, Panel, Spinner, YearSelect } from '../../components/ui'
import { policyApi, type PathwayResult } from '../../lib/api'
import type { Scenario } from '../../lib/repositories/scenarioRepository'
import { PageHeader } from '../../components/PageHeader'
import { useReportingYears } from '../../hooks/useReportingYears'
import { useScenarios } from '../../hooks/useScenarios'

export default function PathwayPage() {
  const { years, year, setYear, error: yearsError } = useReportingYears()
  const [scope1, setScope1] = useState(10)
  const [scope2, setScope2] = useState(20)
  const [scope3, setScope3] = useState(5)
  const [result, setResult] = useState<PathwayResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // --- Saved Scenarios State ---
  const {
    scenarios: savedScenarios,
    loading: scenariosLoading,
    error: scenariosError,
    refresh: refreshScenarios,
    create: createScenario,
    update: updateScenario,
    remove: removeScenario,
  } = useScenarios()
  const [scenarioName, setScenarioName] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    policyApi
      .pathway(year || undefined, scope1, scope2, scope3)
      .then((data) => {
        if (!cancelled) setResult(data)
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [year, scope1, scope2, scope3])

  const comparison = result
    ? [
        { name: 'Baseline', total: result.baseline_total_kg },
        { name: 'Scenario', total: result.projected_total_kg },
      ]
    : []

  // --- CRUD Functions ---
  const handleSaveScenario = async () => {
    if (!scenarioName.trim()) {
      setSaveError('Please enter a name for the scenario.')
      return
    }
    setIsSaving(true)
    setSaveError(null)
    setActionError(null)
    try {
      await createScenario({
        name: scenarioName,
        year,
        scope1,
        scope2,
        scope3,
      })
      setScenarioName('')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save scenario')
    } finally {
      setIsSaving(false)
    }
  }

  const handleLoadScenario = (scenario: Scenario) => {
    setYear(scenario.year)
    setScope1(scenario.scope1)
    setScope2(scenario.scope2)
    setScope3(scenario.scope3)
  }

  const handleStartEdit = (scenario: Scenario) => {
    setEditingId(scenario.id)
    setEditingName(scenario.name)
    setActionError(null)
  }

  const handleCancelEdit = () => {
    setEditingId(null)
    setEditingName('')
    setActionError(null)
  }

  const handleUpdateScenario = async (id: string) => {
    if (!editingName.trim()) {
      setActionError('Please enter a name for the scenario.')
      return
    }

    setUpdatingId(id)
    setActionError(null)
    try {
      await updateScenario(id, { name: editingName.trim() })
      setEditingId(null)
      setEditingName('')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update scenario')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDeleteScenario = async (id: string) => {
    if (!confirm('Are you sure you want to delete this scenario?')) return

    setDeletingId(id)
    setActionError(null)
    try {
      await removeScenario(id)
      if (editingId === id) {
        setEditingId(null)
        setEditingName('')
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete scenario')
    } finally {
      setDeletingId(null)
    }
  }
const shownError = error ?? yearsError


  return (
    <div className="space-y-6">
      <PageHeader
        title="2030 pathway sandbox"
        subtitle="Compare a national baseline against a reduction scenario. Indicative projections only."
        actions={<YearSelect value={year} years={years} onChange={setYear} />}
      />

      {shownError ? <ErrorBox message={shownError} /> : null}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Panel title="Scenario assumptions" description="Reduction applied to each scope">
          <div className="space-y-5">
            <Slider id="scope1" label="Scope 1 reduction" value={scope1} onChange={setScope1} />
            <Slider id="scope2" label="Scope 2 reduction (grid electricity)" value={scope2} onChange={setScope2} />
            <Slider id="scope3" label="Scope 3 reduction (food, waste, laundry)" value={scope3} onChange={setScope3} />
            
            <div className="pt-4 border-t border-forest-shadow space-y-3">
              <h3 className="text-sm font-medium text-paper">Saved Scenarios</h3>

              <div className="space-y-1">
                <label htmlFor="scenario-name" className="sr-only">
                  Scenario name
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    id="scenario-name"
                    type="text"
                    placeholder="Scenario name..."
                    value={scenarioName}
                    onChange={(e) => setScenarioName(e.target.value)}
                    className="border border-atmospheric-teal bg-forest-shadow/60 rounded px-2 py-1 flex-1 text-sm text-paper placeholder:text-soft-sea-glass"
                  />
                  <button
                    type="button"
                    onClick={handleSaveScenario}
                    disabled={isSaving}
                    className="bg-electric-emerald/20 text-electric-emerald border border-electric-emerald/50 px-3 py-1 rounded text-xs font-medium hover:bg-electric-emerald/30 disabled:opacity-50"
                  >
                    {isSaving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
              {saveError ? (
                <p role="alert" className="text-xs text-warm-copper">
                  {saveError}
                </p>
              ) : null}

              {scenariosLoading ? (
                <p role="status" className="text-xs text-soft-sea-glass">
                  Loading saved scenarios…
                </p>
              ) : scenariosError ? (
                <div
                  role="alert"
                  className="rounded border border-warm-copper/60 bg-warm-copper/10 px-3 py-2 text-xs text-warm-copper"
                >
                  <p>Could not load saved scenarios. {scenariosError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null)
                      void refreshScenarios()
                    }}
                    className="mt-1 font-medium underline"
                  >
                    Retry
                  </button>
                </div>
              ) : savedScenarios.length === 0 ? (
                <EmptyState message="No saved scenarios yet." />
              ) : (
                <ul className="space-y-2 max-h-40 overflow-y-auto pr-1">
                  {savedScenarios.map((s) => (
                    <li
                      key={s.id}
                      className="flex justify-between items-center gap-2 bg-forest-shadow/40 p-2 rounded border border-forest-shadow/60"
                    >
                      {editingId === s.id ? (
                        <form
                          className="flex w-full flex-col gap-2"
                          onSubmit={(event) => {
                            event.preventDefault()
                            void handleUpdateScenario(s.id)
                          }}
                        >
                          <label htmlFor={`scenario-name-${s.id}`} className="sr-only">
                            Scenario name
                          </label>
                          <input
                            id={`scenario-name-${s.id}`}
                            type="text"
                            value={editingName}
                            onChange={(event) => setEditingName(event.target.value)}
                            className="w-full rounded border border-atmospheric-teal bg-forest-shadow/60 px-2 py-1 text-sm text-paper"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="submit"
                              disabled={updatingId === s.id}
                              className="rounded border border-electric-emerald/50 bg-electric-emerald/20 px-2 py-1 text-[10px] font-medium text-electric-emerald hover:bg-electric-emerald/30 disabled:opacity-50"
                            >
                              {updatingId === s.id ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelEdit}
                              className="rounded border border-forest-shadow px-2 py-1 text-[10px] text-soft-sea-glass hover:text-paper"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="min-w-0 overflow-hidden">
                            <span className="block truncate text-xs font-medium text-paper">
                              {s.name}
                            </span>
                            <span className="text-[10px] text-misty-blue-teal">
                              {s.year} · S1:{s.scope1}% S2:{s.scope2}% S3:{s.scope3}%
                            </span>
                          </div>
                          <div className="flex shrink-0 flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleLoadScenario(s)}
                              className="text-[10px] text-luminous-mint hover:underline"
                            >
                              Load
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(s)}
                              className="text-[10px] text-soft-sea-glass hover:text-paper hover:underline"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteScenario(s.id)}
                              disabled={deletingId === s.id}
                              className="text-[10px] text-sunset-gold hover:underline disabled:opacity-50"
                            >
                              {deletingId === s.id ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {actionError ? (
                <p role="alert" className="text-xs text-warm-copper">
                  {actionError}
                </p>
              ) : null}
            </div>

            <p className="rounded-[10px] border border-forest-shadow bg-forest-shadow/40 px-3 py-2 text-[11px] text-misty-blue-teal">
              The scenario applies the same percentage reduction to every property, so relative
              differences between districts are preserved.
            </p>
          </div>
        </Panel>

        <div className="space-y-4">
          {loading ? (
            <Spinner label="Running scenario" />
          ) : result ? (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <KpiCard label="Baseline" value={`${(result.baseline_total_kg / 1000).toFixed(1)}k`} unit="kg CO₂e" hairline="bg-misty-blue-teal" />
                <KpiCard label="Projected" value={`${(result.projected_total_kg / 1000).toFixed(1)}k`} unit="kg CO₂e" hairline="bg-luminous-mint" />
                <KpiCard
                  label="Avoided"
                  value={`${(result.avoided_kg / 1000).toFixed(1)}k`}
                  unit="kg CO₂e"
                  delta={`${result.reduction_pct.toFixed(1)}% below baseline`}
                  deltaColor="text-electric-emerald"
                  hairline="bg-electric-emerald"
                />
              </div>
              <Panel title="Baseline vs scenario" description="National total after reductions">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={comparison} margin={{ top: 8, right: 12, bottom: 4, left: -8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(37,84,84,0.35)" />
                    <XAxis dataKey="name" tick={{ fill: '#C4DDD1', fontSize: 12 }} />
                    <YAxis tick={{ fill: '#C4DDD1', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        background: 'rgba(18,60,58,0.92)',
                        border: '1px solid #255454',
                        borderRadius: 10,
                        color: '#F8F9FB',
                      }}
                    />
                    <Bar dataKey="total" name="Total kg CO₂e" fill="#2BE38B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </Panel>
            </>
          ) : null}
        </div>
      </div>
      <Footnote>
        Scenario figures are projections, not verified historical emissions. Every number is derived
        from the deterministic GHG engine.
      </Footnote>
    </div>
  )
}

function Slider({
  id,
  label,
  value,
  onChange,
}: {
  id: string
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-paper">
        {label}
      </label>
      <div className="mt-2 flex items-center gap-3">
        <input
          id={id}
          type="range"
          min={0}
          max={60}
          step={1}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-2 w-full flex-1 cursor-pointer appearance-none rounded-full bg-forest-shadow accent-electric-emerald"
        />
        <output htmlFor={id} className="w-14 text-right text-sm font-semibold text-paper tabular-nums">
          {value}%
        </output>
      </div>
    </div>
  )
}