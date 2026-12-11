import { Link } from 'react-router-dom'
import { EmptyState, ErrorBox, GlassCard, Pill, Spinner } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useResearchRequests } from '../../hooks/useResearchRequests'
import { catalogue } from './catalogue'

export default function MyRequestsPage() {
  const { requests, loading, error } = useResearchRequests()

  if (loading) return <Spinner label="Loading requests" />
  if (error) return <ErrorBox message={error} />

  return (
    <div className="space-y-6">
      <PageHeader title="My requests" subtitle="Track the status of your access requests." />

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
                    <div className="mt-3">
                      <Link
                        to={`/research/requests/${request.id}/edit`}
                        aria-label={`Edit ${request.projectTitle}`}
                        className="inline-flex text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
                      >
                        Edit
                      </Link>
                    </div>
                  ) : null}
                </GlassCard>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
