import { Link, useParams } from 'react-router-dom'
import { EmptyState, ErrorBox, GlassCard, Pill, Spinner } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useSharedRequests } from '../../hooks/useSharedRequests'
import { catalogue } from './catalogue'

export default function PostDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { shared, loading, error } = useSharedRequests()
  const post = shared.find((item) => item.id === id)

  if (loading) return <Spinner label="Loading post" />

  if (error) {
    return (
      <div className="space-y-6">
        <Link
          to="/research"
          className="text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
        >
          Back to research home
        </Link>
        <ErrorBox message={error} />
      </div>
    )
  }

  if (!post) {
    return (
      <div className="space-y-6">
        <Link
          to="/research"
          className="text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
        >
          Back to research home
        </Link>
        <EmptyState message="This post could not be found." />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Link
        to="/research"
        className="text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
      >
        Back to research home
      </Link>

      <PageHeader title={post.publicTitle} subtitle={post.institution} />

      <GlassCard as="article" className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          {post.datasetIds.map((datasetId) => {
            const dataset = catalogue.find((entry) => entry.id === datasetId)
            return dataset ? (
              <Pill key={datasetId} tone="mint">
                {dataset.name}
              </Pill>
            ) : null
          })}
          <time dateTime={post.approvedAt} className="text-xs text-soft-sea-glass">
            {new Date(post.approvedAt).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </time>
        </div>

        <div className="mt-4 space-y-3 text-sm leading-6 text-soft-sea-glass">
          {post.publicDescription.split('\n\n').map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>

        <p className="mt-4 text-sm text-soft-sea-glass">
          Contact{' '}
          <a
            href={`mailto:${post.email}`}
            className="text-luminous-mint underline-offset-4 hover:underline"
          >
            {post.email}
          </a>
        </p>
      </GlassCard>
    </div>
  )
}
