import { useEffect, useMemo, useState } from 'react';
import type {
  ConsentAction,
  ConsentPurpose,
  ConsentRecord,
  ConsentRepository,
} from './consentRepository';

export type ConsentStatus = 'granted' | 'withdrawn' | 'not set';
export type ConsentStatuses = Record<ConsentPurpose, ConsentStatus>;

function latestStatus(records: ConsentRecord[], purpose: ConsentPurpose): ConsentStatus {
  const newest = records.find((record) => record.purpose === purpose);
  return newest?.action ?? 'not set';
}

export function useConsent(repository: ConsentRepository) {
  const [records, setRecords] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  const status = useMemo<ConsentStatuses>(
    () => ({
      policy_dashboards: latestStatus(records, 'policy_dashboards'),
      research_sharing: latestStatus(records, 'research_sharing'),
    }),
    [records],
  );

  const change = async (
    purpose: ConsentPurpose,
    action: ConsentAction,
  ): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      const record = await repository.append({ purpose, action });
      setRecords((current) => [record, ...current]);
      return true;
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not save consent change.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { records, status, loading, error, saving, change };
}
