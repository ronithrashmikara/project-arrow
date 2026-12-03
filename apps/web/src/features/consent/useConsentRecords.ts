import { useEffect, useState } from 'react';
import type { ConsentRecord, ConsentRepository } from './consentRepository';

export function useConsentRecords(repository: ConsentRepository) {
  const [records, setRecords] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    repository
      .list()
      .then((data) => {
        if (cancelled) return;
        setRecords([...data].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Could not load consent records.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [repository]);

  return { records, loading, error };
}
