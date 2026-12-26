import { useEffect, useState } from 'react'
import {
  researchRequestRepo,
  type SharedResearchRequest,
} from '../lib/repositories/researchRequestRepository'

export function useSharedRequests() {
  const [shared, setShared] = useState<SharedResearchRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    researchRequestRepo
      .listShared()
      .then((data) => {
        if (!cancelled) setShared(data)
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
  }, [])

  return { shared, loading, error }
}
