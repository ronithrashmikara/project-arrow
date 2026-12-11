import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, EmptyState, ErrorBox, GlassCard, Modal, Pill, Spinner } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useResearchRequests } from '../../hooks/useResearchRequests'
import {
  researchRequestRepo,
  type ResearchRequest,
} from '../../lib/repositories/researchRequestRepository'
import { catalogue } from './catalogue'

export default function MyRequestsPage() {
  const { requests, loading, error, reload } = useResearchRequests()
  const [cancelTarget, setCancelTarget] = useState<ResearchRequest | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelledMessage, setCancelledMessage] = useState(false)

  function openCancel(request: ResearchRequest) {
    setCancelledMessage(false)
    setCancelError(null)
    setCancelTarget(request)
  }

  async function handleCancel() {
    if (!cancelTarget) return
    setCancelling(true)
    try {
      await researchRequestRepo.cancel(cancelTarget.id)
      setCancelTarget(null)
      setCancelledMessage(true)
      await reload()
    } catch (err) {
      setCancelTarget(null)
      setCancelError(err instanceof Error ? err.message : 'Could not cancel the request.')
    } finally {
      setCancelling(false)
    }
  }

  if (loading) return <Spinner label="Loading requests" />
  if (error) return <ErrorBox message={error} />

  return (
    <div className="space-y-6">
      <PageHeader title="My requests" subtitle="Track the status of your access requests." />

      {cancelError ? <ErrorBox message={cancelError} /> : null}
      {cancelledMessage ? (
        <p role="status" className="text-sm text-soft-sea-glass">
          Request cancelled.
        </p>
      ) : null}

      {requests.length === 0 ? (
        <div className="space-y-4">
          <EmptyState message="You have not submitted any requests yet." />
          <Link
            to="/research/request"
            className="inline-flex text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
          >
            Request access
          </Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {requests.map((request) => {
            const statusTone =
              request.status === 'Pending'
                ? 'gold'
                : request.status === 'Approved'
                  ? 'mint'
                  : 'copper'

            return (
              <li key={request.id}>
                <GlassCard as="article" className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h2 className="text-sm font-semibold text-paper">{request.projectTitle}</h2>
                    <Pill tone={statusTone}>{request.status}</Pill>
                  </div>
                  <p className="mt-1 text-xs text-soft-sea-glass">
                    Request <span className="font-mono text-paper">{request.id}</span>
                  </p>
                  <time dateTime={request.createdAt} className="mt-1 block text-xs text-soft-sea-glass">
                    Submitted{' '}
                    {new Date(request.createdAt).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </time>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {request.datasetIds.map((id) => {
                      const dataset = catalogue.find((item) => item.id === id)
                      return dataset ? <Pill key={id}>{dataset.name}</Pill> : null
                    })}
                    {request.shareOnHome ? (
                      <Pill>Shown on Research home after approval</Pill>
                    ) : null}
                  </div>
                  {request.status === 'Pending' ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <Link
                        to={`/research/requests/${request.id}/edit`}
                        aria-label={`Edit ${request.projectTitle}`}
                        className="inline-flex text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
                      >
                        Edit
                      </Link>
                      <Button
                        variant="ghost"
                        className="text-warm-copper"
                        aria-label={`Cancel ${request.projectTitle}`}
                        onClick={() => openCancel(request)}
                      >
                        Cancel request
                      </Button>
                    </div>
                  ) : null}
                </GlassCard>
              </li>
            )
          })}
        </ul>
      )}

      <Modal
        open={cancelTarget !== null}
        title="Cancel this request?"
        onClose={() => {
          if (!cancelling) setCancelTarget(null)
        }}
      >
        <div className="space-y-3 text-sm text-soft-sea-glass">
          <p>
            Project: <span className="text-paper">{cancelTarget?.projectTitle}</span>
          </p>
          <p>
            The request will be marked Cancelled and will not be reviewed. You can submit a new
            request at any time.
          </p>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button onClick={() => setCancelTarget(null)} disabled={cancelling}>
            Keep request
          </Button>
          <Button variant="primary" onClick={handleCancel} disabled={cancelling}>
            {cancelling ? 'Cancelling…' : 'Yes, cancel request'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
