import { useEffect, useState } from 'react'
import { policyApi, type SegmentStat, type SizeBandStat, type TrendPoint } from '../../lib/api'

export function useSegmentsTrends(year: string) {
  const [segments, setSegments] = useState<SegmentStat[]>([])
  const [sizeBands, setSizeBands] = useState<SizeBandStat[]>([])
  const [trends, setTrends] = useState<TrendPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    Promise.all([
      policyApi.bySegment(year || undefined),
      policyApi.bySizeBand(year || undefined),
      policyApi.trends(year || undefined),
    ])
      .then(([segmentData, sizeBandData, trendData]) => {
        if (cancelled) return
        setSegments(segmentData)
        setSizeBands(sizeBandData)
        setTrends([...trendData].sort((a, b) => a.period.localeCompare(b.period)))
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

  return { segments, sizeBands, trends, loading, error }
}
