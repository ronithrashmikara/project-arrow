import { useEffect, useState } from 'react'
import { request } from './api'

export function useResource(path) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const current = result?.revision === revision && result.path === path ? result : null

  useEffect(() => {
    const controller = new AbortController()
    request(path, { signal: controller.signal })
      .then((data) => setResult({ data, path, revision }))
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ error: error.message, path, revision })
      })
    return () => controller.abort()
  }, [path, revision])

  const previousData = !current && result?.path === path ? result.data : undefined
  return {
    data: previousData,
    ...current,
    loading: !current,
    reload: () => setRevision((value) => value + 1),
  }
}
