import { useState } from 'react';
import {
  Button,
  EmptyState,
  ErrorBox,
  Footnote,
  Panel,
  Pill,
  Spinner,
} from '../../components/ui';
import {
  consentRepo,
  type ConsentAction,
  type ConsentPurpose,
  type ConsentRepository,
} from './consentRepository';
import { useConsent, type ConsentStatus } from './useConsent';

const PURPOSES: {
  id: ConsentPurpose;
  title: string;
  description: string;
}[] = [
  {
    id: 'policy_dashboards',
    title: 'Policy dashboards',
    description:
      'Include my anonymised figures in national dashboards for policy analysts.',
  },
  {
    id: 'research_sharing',
    title: 'Approved research',
    description:
      'Include my anonymised figures in datasets released to approved researchers.',
  },
];

const STATUS_META: Record<
  ConsentStatus,
  { label: string; tone: 'mint' | 'copper' | 'gold' }
> = {
  granted: { label: 'Granted', tone: 'mint' },
  withdrawn: { label: 'Withdrawn', tone: 'copper' },
  'not set': { label: 'Not set', tone: 'gold' },
};

const ACTION_LABEL: Record<ConsentAction, string> = {
  granted: 'Granted',
  withdrawn: 'Withdrawn',
};

function purposeTitle(purpose: ConsentPurpose): string {
  return PURPOSES.find((item) => item.id === purpose)?.title ?? purpose;
}

function formatRecordedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function HotelConsentSettings({
  repository = consentRepo,
}: {
  repository?: ConsentRepository;
}) {
  const { records, status, loading, error, saving, change } =
    useConsent(repository);
  const [confirming, setConfirming] = useState<ConsentPurpose | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const handleChange = async (
    purpose: ConsentPurpose,
    action: ConsentAction,
  ) => {
    const success = await change(purpose, action);
    if (!success) return;

    setAnnouncement(`${purposeTitle(purpose)} consent ${action}.`);
    if (action === 'withdrawn') setConfirming(null);
  };

  return (
    <Panel
      title="Data sharing consent"
      description="Control how your anonymised figures may be used. Every change is recorded and never overwritten."
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>

      {loading ? (
        <Spinner label="Loading consent settings" />
      ) : (
        <>
          {error ? (
            <div className="mb-4">
              <ErrorBox message={error} />
            </div>
          ) : null}

          <ul className="space-y-3">
            {PURPOSES.map((purpose) => {
              const current = status[purpose.id];
              const meta = STATUS_META[current];
              const isConfirming = confirming === purpose.id;

              return (
                <li
                  key={purpose.id}
                  className="rounded-[10px] border border-forest-shadow bg-forest-shadow/40 px-4 py-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-paper">
                        {purpose.title}
                      </h3>
                      <p className="mt-1 text-xs leading-[18px] text-soft-sea-glass">
                        {purpose.description}
                      </p>
                    </div>
                    <Pill tone={meta.tone}>{meta.label}</Pill>
                  </div>

                  <div className="mt-3">
                    {isConfirming ? (
                      <div className="rounded-[10px] border border-warm-copper/60 bg-warm-copper/10 px-3 py-3">
                        <p className="text-xs leading-[18px] text-soft-sea-glass">
                          Withdraw consent for{' '}
                          <span className="font-medium text-paper">
                            {purpose.title}
                          </span>
                          ? This adds a new withdrawal record and keeps all past
                          records.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            onClick={() =>
                              void handleChange(purpose.id, 'withdrawn')
                            }
                            disabled={saving}
                          >
                            Confirm withdrawal
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => setConfirming(null)}
                            disabled={saving}
                          >
                            Keep consent
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        variant={current === 'granted' ? 'secondary' : 'primary'}
                        onClick={() => {
                          if (current === 'granted') {
                            setConfirming(purpose.id);
                          } else {
                            void handleChange(purpose.id, 'granted');
                          }
                        }}
                        disabled={saving}
                      >
                        {current === 'granted'
                          ? 'Withdraw consent'
                          : 'Grant consent'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <section className="mt-6 border-t border-forest-shadow pt-4">
            <h3 className="text-sm font-semibold text-paper">
              Recent consent activity
            </h3>
            {records.length === 0 ? (
              <div className="mt-3">
                <EmptyState message="No consent activity yet." />
              </div>
            ) : (
              <ul className="mt-3 space-y-2">
                {records.slice(0, 5).map((record) => (
                  <li
                    key={record.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-forest-shadow bg-forest-shadow/40 px-3 py-2 text-xs"
                  >
                    <span className="text-soft-sea-glass">
                      <span className="font-medium text-paper">
                        {ACTION_LABEL[record.action]}
                      </span>
                      {' · '}
                      {purposeTitle(record.purpose)}
                    </span>
                    <time
                      dateTime={record.recordedAt}
                      className="text-soft-sea-glass"
                    >
                      {formatRecordedAt(record.recordedAt)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <div className="mt-5">
        <Footnote>
          Consent records are never edited or deleted. Granting or withdrawing
          adds a new record. Groups smaller than 5 properties are always
          suppressed (k ≥ 5).
        </Footnote>
      </div>
    </Panel>
  );
}
