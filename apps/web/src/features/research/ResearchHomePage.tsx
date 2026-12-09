import { Footnote, GlassCard, Panel, Pill } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { catalogue } from './catalogue'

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
        <h2 className="text-sm font-semibold text-paper">Data catalogue</h2>
        <ul className="grid gap-4 lg:grid-cols-2">
          {catalogue.map((dataset) => (
            <li key={dataset.id}>
              <GlassCard as="article" className="h-full px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-paper">{dataset.name}</h3>
                  <Pill>k ≥ {dataset.kThreshold}</Pill>
                </div>
                <p className="mt-2 text-xs leading-[18px] text-soft-sea-glass">
                  {dataset.description}
                </p>
                <div className="mt-4 flex items-center justify-between text-xs text-soft-sea-glass">
                  <span>Rows</span>
                  <span className="text-paper tabular-nums">{dataset.rows.toLocaleString()}</span>
                </div>
                <p className="mt-2 break-all font-mono text-[11px] text-soft-sea-glass">
                  SHA-256 {dataset.sha256}
                </p>
              </GlassCard>
            </li>
          ))}
        </ul>
      </section>

      <Footnote>
        All catalogue datasets are aggregated and screened to at least five contributing properties
        before release. Property identities, contacts and raw evidence are never included.
      </Footnote>
    </div>
  )
}
