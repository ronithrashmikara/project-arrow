import { Link } from 'react-router-dom'
import { GlassCard, Panel, Pill } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { recentResearch } from './recentResearch'

export default function ResearchHomePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Research home"
        subtitle="Anonymised datasets for approved research · k ≥ 5 enforced"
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
        <ul className="grid gap-4 lg:grid-cols-2">
          {recentResearch.map((item) => (
            <li key={item.id}>
              <GlassCard as="article" className="h-full px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-paper">
                    <Link
                      to={`/research/posts/${item.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {item.title}
                    </Link>
                  </h3>
                  <Pill>
                    {item.datasetName} · {item.releaseVersion}
                  </Pill>
                </div>
                <p className="mt-1 text-xs text-soft-sea-glass">{item.institution}</p>
                <p className="mt-2 text-xs leading-[18px] text-soft-sea-glass">{item.summary}</p>
                <time
                  dateTime={item.publishedOn}
                  className="mt-4 block text-xs text-soft-sea-glass"
                >
                  {new Date(item.publishedOn).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </time>
              </GlassCard>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
