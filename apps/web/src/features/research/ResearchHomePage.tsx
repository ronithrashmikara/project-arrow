import { Link } from 'react-router-dom'
import { EmptyState, ErrorBox, GlassCard, Panel, Pill, Spinner } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useSharedRequests } from '../../hooks/useSharedRequests'
import { catalogue } from './catalogue'

export default function ResearchHomePage() {
  const { shared, loading, error } = useSharedRequests()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Research home"
        subtitle="Anonymised datasets for approved research A� k �%� 5 enforced"
      />

      <Panel title="How access works">
        <div className="space-y-2 text-sm text-soft-sea-glass">
          <p>Request access to the datasets you need.</p>
          <p>Accept the data-use agreement for each approved request.</p>
          <p>Download approved releases from the research portal.</p>
        </div>
      </Panel>

      <section className="space-y-4">
        <h2 className="text-sm font-semibold text-paper">Recent research</h2>
        {loading ? <Spinner label="Loading shared research" /> : null}
        {!loading && error ? <ErrorBox message={error} /> : null}
        {!loading && !error && shared.length === 0 ? (
          <EmptyState message="No approved research has been shared yet." />
        ) : null}
        {!loading && !error && shared.length > 0 ? (
          <ul className="grid gap-4 lg:grid-cols-2">
            {shared.map((item) => (
              <li key={item.id}>
                <GlassCard as="article" className="h-full px-5 py-4">
                  <h3 className="text-sm font-semibold text-paper">
                    <Link
                      to={`/research/posts/${item.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {item.publicTitle}
                    </Link>
                  </h3>
                  <p className="mt-1 text-xs text-soft-sea-glass">{item.institution}</p>
                  <p className="mt-2 text-xs leading-[18px] text-soft-sea-glass">
                    {item.publicDescription}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {item.datasetIds.map((id) => {
                      const dataset = catalogue.find((entry) => entry.id === id)
                      return dataset ? (
                        <Pill key={id} tone="mint">
                          {dataset.name}
                        </Pill>
                      ) : null
                    })}
                  </div>
                  <time dateTime={item.approvedAt} className="mt-4 block text-xs text-soft-sea-glass">
                    {new Date(item.approvedAt).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </time>
                </GlassCard>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  )
}
