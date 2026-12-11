import { Link, useParams } from 'react-router-dom'
import { EmptyState, GlassCard, Pill } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { recentResearch } from './recentResearch'

export default function PostDetailPage() {
  const { id } = useParams()
  const post = recentResearch.find((item) => item.id === id)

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

      <PageHeader title={post.title} subtitle={post.institution} />

      <GlassCard as="article" className="px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <Pill>
            {post.datasetName} · {post.releaseVersion}
          </Pill>
          <time dateTime={post.publishedOn} className="text-xs text-soft-sea-glass">
            {new Date(post.publishedOn).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </time>
        </div>

        <div className="mt-4 space-y-3 text-sm leading-6 text-soft-sea-glass">
          {post.description.split('\n\n').map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>

        {post.contactEmail ? (
          <p className="mt-4 text-sm text-soft-sea-glass">
            Contact{' '}
            <a
              href={`mailto:${post.contactEmail}`}
              className="text-luminous-mint underline-offset-4 hover:underline"
            >
              {post.contactEmail}
            </a>
          </p>
        ) : null}
      </GlassCard>
    </div>
  )
}
