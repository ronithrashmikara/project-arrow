import { useEffect, useState, useMemo } from 'react'
import { Button, ErrorBox, LockBadge, Panel, Spinner, YearSelect, Input } from '../../components/ui'
import { policyApi, type DistrictHeatStat } from '../../lib/api'
import { rampColour } from './charts/HeatMap'
import { PageHeader } from '../../components/PageHeader'
import { useReportingYears } from '../../hooks/useReportingYears'

export default function DistrictPage() {
  const { years, year, setYear, error: yearsError } = useReportingYears()
  const [districts, setDistricts] = useState<DistrictHeatStat[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    policyApi
      .districtStats(year || undefined)
      .then((data) => {
        if (!cancelled) setDistricts(data)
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
  }, [year])

  const filteredDistricts = useMemo(() => {
    return districts.filter((district) => {
      const matchesSearch =
        search === '' ||
        district.district.toLowerCase().includes(search.toLowerCase()) ||
        district.province.toLowerCase().includes(search.toLowerCase())
      return matchesSearch
    })
  }, [districts, search])

  if (loading) return <Spinner label="Loading district data" />
  const shownError = error ?? yearsError
  if (shownError) return <ErrorBox message={shownError} />

  const published = filteredDistricts.filter((district) => !district.suppressed)
  const max = published.length ? Math.max(...published.map((d) => d.median_intensity)) : 1
  const min = published.length ? Math.min(...published.map((d) => d.median_intensity)) : 0

  return (
    <div className="space-y-6">
      <PageHeader
        title="By district"
        subtitle="District aggregates"
        actions={
          <>
            <YearSelect value={year} years={years} onChange={setYear} />
            <a href={policyApi.exportUrl(year || undefined)} download>
              <Button variant="secondary" icon="⭳">
                Export CSV
              </Button>
            </a>
          </>
        }
      />

      <Panel
        title="District table"
        description="k ≥ 5 enforced"
        bodyClassName="px-0 pb-0"
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Input
              id="district-search"
              label="Search"
              placeholder="Search district or province..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-64"
            />
            <Button
              onClick={() => setSearch('')}
              className="ml-2 h-11 px-3"
              variant="ghost"
              title="Clear search"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </Button>
          </div>
        }
      >
        <div className="max-h-[620px] overflow-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              District emissions aggregates for the selected reporting year
            </caption>
            <thead className="sticky top-0 bg-deep-forest/95 backdrop-blur">
              <tr className="border-b border-forest-shadow text-[11px] uppercase tracking-wide text-soft-sea-glass">
                <th scope="col" className="px-5 py-3 font-medium">
                  District
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Province
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Properties
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Guest nights
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Total kg CO₂e
                </th>
                <th scope="col" className="px-5 py-3 text-right font-medium">
                  Median kg CO₂e / GN
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredDistricts.map((district) => {
                const ratio = max === min ? 0 : (district.median_intensity - min) / (max - min)
                return (
                  <tr
                    key={district.district}
                    className="border-b border-forest-shadow/60 transition-colors hover:bg-forest-shadow/50"
                  >
                    <th scope="row" className="px-5 py-3 font-medium text-paper">
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 rounded-full border border-mountain-teal"
                          style={{
                            background: district.suppressed
                              ? 'repeating-linear-gradient(45deg,#0C2B25 0 3px,rgba(72,118,116,0.35) 3px 6px)'
                              : rampColour(district.median_intensity, min, max),
                            opacity: district.suppressed ? 0.6 : 0.4 + ratio * 0.6,
                          }}
                        />
                        {district.district}
                      </span>
                    </th>
                    <td className="px-3 py-3 text-soft-sea-glass">{district.province}</td>
                    <td className="px-3 py-3 text-right text-paper tabular-nums">
                      {district.suppressed ? '—' : district.property_count}
                    </td>
                    <td className="px-3 py-3 text-right text-paper tabular-nums">
                      {district.suppressed ? '—' : district.guest_nights.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right text-paper tabular-nums">
                      {district.suppressed ? '—' : district.total_kg.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {district.suppressed ? (
                        <LockBadge />
                      ) : (
                        <span className="text-paper tabular-nums">{district.median_intensity}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}