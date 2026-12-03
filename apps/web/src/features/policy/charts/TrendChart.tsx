import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { EmptyState, Footnote } from '../../../components/ui'
import type { TrendPoint } from '../../../lib/api'

export default function TrendChart({
  points,
  height = 300,
}: {
  points: TrendPoint[]
  height?: number
}) {
  const published = points.filter((point) => !point.suppressed)
  const suppressedCount = points.length - published.length

  if (published.length === 0) {
    return <EmptyState message="No published trend periods to show." />
  }

  const first = published[0].label
  const last = published[published.length - 1].label

  return (
    <div>
      <div
        role="img"
        aria-label={`Line chart of national kg CO₂e per guest night by period, from ${first} to ${last}`}
      >
        <ResponsiveContainer width="100%" height={height}>
          <LineChart data={published} margin={{ top: 8, right: 12, bottom: 4, left: -8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(37,84,84,0.35)" />
            <XAxis dataKey="label" tick={{ fill: '#C4DDD1', fontSize: 12 }} />
            <YAxis tick={{ fill: '#C4DDD1', fontSize: 11 }} />
            <Tooltip
              contentStyle={{
                background: 'rgba(18,60,58,0.92)',
                border: '1px solid #255454',
                borderRadius: 10,
                color: '#F8F9FB',
              }}
            />
            <Line
              type="monotone"
              dataKey="kg_per_guest_night"
              name="National kg CO₂e / GN"
              stroke="#2BE38B"
              strokeWidth={2}
              dot={{ r: 3, fill: '#2BE38B' }}
              activeDot={{ r: 5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {suppressedCount > 0 ? (
        <div className="mt-2">
          <Footnote>{`${suppressedCount} periods suppressed (k < 5).`}</Footnote>
        </div>
      ) : null}

      <table className="sr-only">
        <caption>National kg CO₂e per guest night by period</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">kg CO₂e / GN</th>
            <th scope="col">Guest nights</th>
          </tr>
        </thead>
        <tbody>
          {published.map((point) => (
            <tr key={point.period}>
              <th scope="row">{point.label}</th>
              <td>{point.kg_per_guest_night}</td>
              <td>{point.guest_nights}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
