import { EmptyState, LockBadge } from '../../components/ui'
import type { GroupStat } from '../../lib/api'

export function GroupStatsTable({
  caption,
  labelHeader,
  rows,
}: {
  caption: string
  labelHeader: string
  rows: { label: string; stat: GroupStat }[]
}) {
  if (rows.length === 0) {
    return <EmptyState message="No groups to show for this period." />
  }

  const published = rows.filter((row) => !row.stat.suppressed)
  const max = published.length
    ? Math.max(...published.map((row) => row.stat.kg_per_guest_night))
    : 0

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-deep-forest/95 backdrop-blur">
          <tr className="border-b border-forest-shadow text-[11px] uppercase tracking-wide text-soft-sea-glass">
            <th scope="col" className="px-5 py-3 font-medium">
              {labelHeader}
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
              kg CO₂e / GN
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.label}
              className="border-b border-forest-shadow/60 transition-colors hover:bg-forest-shadow/50"
            >
              <th scope="row" className="px-5 py-3 font-medium text-paper">
                {row.label}
              </th>
              {row.stat.suppressed ? (
                <td colSpan={4} className="px-5 py-3 text-right">
                  <span className="mr-2 text-soft-sea-glass">— — — —</span>
                  <LockBadge />
                </td>
              ) : (
                <>
                  <td className="px-3 py-3 text-right text-paper tabular-nums">
                    {row.stat.property_count}
                  </td>
                  <td className="px-3 py-3 text-right text-paper tabular-nums">
                    {row.stat.guest_nights.toLocaleString()}
                  </td>
                  <td className="px-3 py-3 text-right text-paper tabular-nums">
                    {row.stat.total_kg.toLocaleString()}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span className="text-paper tabular-nums">
                      {row.stat.kg_per_guest_night}
                    </span>
                    <div className="ml-auto mt-1 h-1.5 w-16 rounded-full bg-forest-shadow">
                      <div
                        aria-hidden="true"
                        className="h-1.5 rounded-full bg-electric-emerald"
                        style={{
                          width: `${max ? (row.stat.kg_per_guest_night / max) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
