import {
  Bar,
  BarChart,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { CategoryStat } from '../../../lib/api'

type AveragePoint = {
  category: string
  average: number
}

export default function CategoryBarChart({ data }: { data: CategoryStat[] }) {
  const published: AveragePoint[] = data
    .filter((item) => !item.suppressed && item.values.length > 0)
    .map((item) => ({
      category:
        item.category === 'Guest House A/B/C & B&B' ? 'Guest House' : item.category,
      average:
        item.mean ?? item.values.reduce((sum, value) => sum + value, 0) / item.values.length,
    }))
    .sort((a, b) => b.average - a.average)

  if (!published.length) {
    return (
      <p className="flex h-full items-center justify-center text-sm text-soft-sea-glass">
        No category met the k ≥ 5 publication threshold.
      </p>
    )
  }

  const highest = published[0]
  const lowest = published[published.length - 1]
  const chartHeight = published.length * 56 + 32

  return (
    <div
      role="img"
      aria-label={`Average emissions by category. Highest average is ${highest.category} at ${highest.average.toFixed(1)} kg CO₂e per guest night. Lowest average is ${lowest.category} at ${lowest.average.toFixed(1)} kg CO₂e per guest night.`}
    >
      <ResponsiveContainer width="100%" height={chartHeight}>
        <BarChart
          data={published}
          layout="vertical"
          margin={{ top: 8, right: 64, bottom: 8, left: 200 }}
        >
          <XAxis
            type="number"
            domain={[0, 'dataMax']}
            axisLine={false}
            tickLine={false}
            tick={false}
          />
          <YAxis
            type="category"
            dataKey="category"
            width={190}
            tick={{ fill: '#C4DDD1', fontSize: 12 }}
          />
          <Tooltip
            cursor={{ fill: 'rgba(37,84,84,0.25)' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const point = payload[0].payload as AveragePoint
              return (
                <div
                  style={{
                    background: 'rgba(18,60,58,0.92)',
                    border: '1px solid #255454',
                    borderRadius: 10,
                    color: '#F8F9FB',
                    padding: '8px 12px',
                    fontSize: 12,
                  }}
                >
                  <p>Average: {point.average.toFixed(1)} kg CO₂e per guest night</p>
                </div>
              )
            }}
          />
          <Bar dataKey="average" fill="#2BE38B" radius={[0, 6, 6, 0]} barSize={28}>
            <LabelList
              dataKey="average"
              position="right"
              formatter={(value) => Number(value).toFixed(1)}
              style={{ fill: '#F8F9FB', fontSize: 11 }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
