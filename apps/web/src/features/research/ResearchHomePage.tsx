import { EmptyState, Footnote, Panel } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'

export default function ResearchHomePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Research portal"
        subtitle="Anonymised data for approved researchers · k ≥ 5 enforced"
      />

      <Panel title="Coming next">
        <EmptyState message="The data catalogue, access requests and approved downloads will appear here." />
      </Panel>

      <Footnote>
        Research access is limited to anonymised, aggregated data. Property identities, contacts,
        evidence images and raw bills are never included.
      </Footnote>
    </div>
  )
}
