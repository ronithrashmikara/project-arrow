import { useCallback, useEffect, useState } from 'react'
import { apiScenarioRepo } from '../lib/repositories/apiScenarioRepository'
import {
  type Scenario,
  type ScenarioInput,
  type ScenarioRepository,
  type ScenarioUpdates,
} from '../lib/repositories/scenarioRepository'

// One job: own saved-scenario state and talk to the repository contract.
export function useScenarios(repository: ScenarioRepository = apiScenarioRepo) {
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setScenarios(await repository.list())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scenarios')
    } finally {
      setLoading(false)
    }
  }, [repository])

  useEffect(() => {
    let cancelled = false

    repository
      .list()
      .then((data) => {
        if (cancelled) return
        setScenarios(data)
        setLoading(false)
      })
      .catch((err: Error) => {
        if (cancelled) return
        setError(err.message)
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [repository])

  const create = useCallback(
    async (input: ScenarioInput) => {
      const created = await repository.create(input)
      setScenarios((previous) => [...previous, created])
      return created
    },
    [repository],
  )

  const update = useCallback(
    async (id: string, updates: ScenarioUpdates) => {
      const updated = await repository.update(id, updates)
      setScenarios((previous) => previous.map((scenario) => (scenario.id === id ? updated : scenario)))
      return updated
    },
    [repository],
  )

  const remove = useCallback(
    async (id: string) => {
      await repository.remove(id)
      setScenarios((previous) => previous.filter((scenario) => scenario.id !== id))
    },
    [repository],
  )

  return { scenarios, loading, error, refresh, create, update, remove }
}
