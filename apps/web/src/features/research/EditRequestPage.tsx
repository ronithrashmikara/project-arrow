import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { EmptyState, ErrorBox, Panel, Spinner } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { useResearchRequests } from '../../hooks/useResearchRequests'
import { researchRequestRepo } from '../../lib/repositories/researchRequestRepository'
import { RequestForm, type RequestFormValues } from './RequestForm'

export default function EditRequestPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { requests, loading, error } = useResearchRequests()
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const request = requests.find((item) => item.id === id)

  async function handleSubmit(values: RequestFormValues) {
    if (!id) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await researchRequestRepo.update(id, {
        fullName: values.fullName,
        email: values.email,
        institution: values.institution,
        projectTitle: values.projectTitle,
        purpose: values.purpose,
        datasetIds: values.datasetIds,
        publicTitle: values.publicTitle,
        publicDescription: values.publicDescription,
      })
      navigate('/research/requests')
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not save the request.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <Link
        to="/research/requests"
        className="inline-flex text-sm font-medium text-luminous-mint underline-offset-4 hover:underline"
      >
        Back to my requests
      </Link>

      <PageHeader title="Edit request" subtitle={id ? `Request ${id}` : undefined} />

      {loading ? <Spinner label="Loading request" /> : null}
      {!loading && error ? <ErrorBox message={error} /> : null}

      {!loading && !error && (!request || request.status !== 'Pending') ? (
        <EmptyState message="This request can no longer be edited." />
      ) : null}

      {!loading && !error && request && request.status === 'Pending' ? (
        <Panel title="Request details">
          {submitError ? (
            <div className="mb-4">
              <ErrorBox message={submitError} />
            </div>
          ) : null}

          <RequestForm
            initialValues={{
              fullName: request.fullName,
              email: request.email,
              institution: request.institution,
              projectTitle: request.projectTitle,
              purpose: request.purpose,
              datasetIds: request.datasetIds,
              shareOnHome: request.shareOnHome === true,
              publicTitle: request.publicTitle ?? '',
              publicDescription: request.publicDescription ?? '',
            }}
            onSubmit={handleSubmit}
            submitLabel={submitting ? 'Saving...' : 'Save changes'}
            sharingLocked
            disabled={submitting}
          />
        </Panel>
      ) : null}
    </div>
  )
}
