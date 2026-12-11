import { useCallback, useEffect, useState } from 'react'
import {
  researchRequestRepo,
  type ResearchRequest,
} from '../lib/repositories/researchRequestRepository'

export function useResearchRequests() {
  const [requests, setRequests] = useState<ResearchRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const data = await researchRequestRepo.list()
      setRequests(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load requests.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { requests, loading, error, reload }
}
