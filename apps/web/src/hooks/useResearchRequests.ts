import { useEffect, useState } from 'react'
import {
  researchRequestRepo,
  type ResearchRequest,
} from '../lib/repositories/researchRequestRepository'

export function useResearchRequests() {
  const [requests, setRequests] = useState<ResearchRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    researchRequestRepo
      .list()
      .then((data) => {
        if (!cancelled) setRequests(data)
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

  return { requests, loading, error }
}
