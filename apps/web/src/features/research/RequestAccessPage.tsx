import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ErrorBox, Modal, Panel } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { researchRequestRepo } from '../../lib/repositories/researchRequestRepository'
import { RequestForm, type RequestFormValues } from './RequestForm'

export default function RequestAccessPage() {
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submittedOpen, setSubmittedOpen] = useState(false)
  const [pendingValues, setPendingValues] = useState<RequestFormValues | null>(null)

  function handleFormSubmit(values: RequestFormValues) {
    setSubmitError(null)
    setPendingValues(values)
    setConfirmOpen(true)
  }

  async function handleConfirm() {
    if (!pendingValues) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await researchRequestRepo.create({
        fullName: pendingValues.fullName,
        email: pendingValues.email,
        institution: pendingValues.institution,
        projectTitle: pendingValues.projectTitle,
        purpose: pendingValues.purpose,
        datasetIds: pendingValues.datasetIds,
        shareOnHome: pendingValues.shareOnHome,
        publicTitle: pendingValues.shareOnHome ? pendingValues.publicTitle : undefined,
        publicDescription: pendingValues.shareOnHome ? pendingValues.publicDescription : undefined,
      })
      setConfirmOpen(false)
      setSubmittedOpen(true)
    } catch (error) {
      setConfirmOpen(false)
      setSubmitError(error instanceof Error ? error.message : 'Could not submit the request.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Request access"
        subtitle="Tell us who you are and what you need. Requests are reviewed before any data is released."
      />

      <Panel title="Access request">
        {submitError ? (
          <div className="mb-4">
            <ErrorBox message={submitError} />
          </div>
        ) : null}

        <RequestForm
          onSubmit={handleFormSubmit}
          submitLabel={submitting ? 'Submitting.' : 'Submit request'}
          disabled={submitting}
        />
      </Panel>

      <Modal
        open={confirmOpen}
        title="Submit this request?"
        onClose={() => setConfirmOpen(false)}
      >
        <div className="space-y-3 text-sm text-soft-sea-glass">
          <p>
            Project: <span className="text-paper">{pendingValues?.projectTitle}</span>
          </p>
          <p>
            Datasets requested:{' '}
            <span className="text-paper">{pendingValues?.datasetIds.length ?? 0}</span>
          </p>
          {pendingValues?.shareOnHome ? (
            <p className="text-warm-copper">
              Your email and request will be shown on Research home after approval. You cannot take
              this back.
            </p>
          ) : null}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Go back
          </Button>
          <Button variant="primary" onClick={handleConfirm} disabled={submitting}>
            {submitting ? 'Submitting.' : 'Yes, submit'}
          </Button>
        </div>
      </Modal>

      <Modal
        open={submittedOpen}
        title="Request submitted"
        dismissible={false}
        onClose={() => setSubmittedOpen(false)}
      >
        <div role="status" className="text-sm text-soft-sea-glass">
          Your request is Pending review. You can track it under My requests.
        </div>
        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={() => navigate('/research/requests')}>
            View my requests
          </Button>
        </div>
      </Modal>
    </div>
  )
}
