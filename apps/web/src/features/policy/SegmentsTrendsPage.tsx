import { ErrorBox, Footnote, Panel, Spinner, YearSelect } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useReportingYears } from '../../hooks/useReportingYears'
import { useSegmentsTrends } from './useSegmentsTrends'
import { GroupStatsTable } from './GroupStatsTable'
import TrendChart from './charts/TrendChart'

export default function SegmentsTrendsPage() {
  const { years, year, setYear, error: yearsError } = useReportingYears()
  const { segments, sizeBands, trends, loading, error } = useSegmentsTrends(year)

  if (loading) return <Spinner label="Loading segments and trends" />
  const shownError = error ?? yearsError
  if (shownError) return <ErrorBox message={shownError} />

  const segmentRows = segments.map((segment) => ({
    label: segment.segment,
    stat: segment,
  }))
  const sizeBandRows = sizeBands.map((sizeBand) => ({
    label: sizeBand.size_band,
    stat: sizeBand,
  }))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Segments and trends"
        subtitle={`National comparison for ${year || 'all reporting years'} · k ≥ 5 enforced`}
        actions={<YearSelect value={year} years={years} onChange={setYear} />}
      />

      <Panel
        title="Trend over time"
        description="National kg CO₂e per guest night by period, from total emissions divided by total guest nights"
      >
        <TrendChart points={trends} />
      </Panel>

      <Panel title="By segment">
        <GroupStatsTable
          caption="National emissions by segment"
          labelHeader="Segment"
          rows={segmentRows}
        />
      </Panel>

      <Panel title="By size band">
        <GroupStatsTable
          caption="National emissions by size band"
          labelHeader="Size band"
          rows={sizeBandRows}
        />
      </Panel>

      <Footnote>
        Groups with fewer than 5 consenting properties are suppressed server-side and never sent to
        the browser. Figures are estimates from versioned Sri Lankan emission factors and are not a
        certified audit.
      </Footnote>
    </div>
  )
}
