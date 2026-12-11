import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ErrorBox, Input, Modal, Panel } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { researchRequestRepo } from '../../lib/repositories/researchRequestRepository'
import { catalogue } from './catalogue'

type FormState = {
  fullName: string
  email: string
  institution: string
  projectTitle: string
  purpose: string
  datasetIds: string[]
  shareOnHome: boolean
  publicTitle: string
  publicDescription: string
}

type FormErrors = Partial<Record<keyof FormState, string>>

const EMPTY_FORM: FormState = {
  fullName: '',
  email: '',
  institution: '',
  projectTitle: '',
  purpose: '',
  datasetIds: [],
  shareOnHome: false,
  publicTitle: '',
  publicDescription: '',
}

const FIELD_IDS: Record<keyof FormState, string> = {
  fullName: 'request-full-name',
  email: 'request-email',
  institution: 'request-institution',
  projectTitle: 'request-project-title',
  purpose: 'request-purpose',
  datasetIds: 'request-datasets',
  shareOnHome: 'request-share-on-home',
  publicTitle: 'request-public-title',
  publicDescription: 'request-public-description',
}

export default function RequestAccessPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<FormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submittedOpen, setSubmittedOpen] = useState(false)

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  function toggleDataset(id: string) {
    setForm((current) => ({
      ...current,
      datasetIds: current.datasetIds.includes(id)
        ? current.datasetIds.filter((value) => value !== id)
        : [...current.datasetIds, id],
    }))
  }

  function toggleSharing(checked: boolean) {
    setForm((current) => ({
      ...current,
      shareOnHome: checked,
      publicTitle: checked ? current.publicTitle : '',
      publicDescription: checked ? current.publicDescription : '',
    }))
    if (!checked) {
      setErrors((current) => {
        const next = { ...current }
        delete next.publicTitle
        delete next.publicDescription
        return next
      })
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const next: FormErrors = {}
    if (!form.fullName.trim()) next.fullName = 'Enter your full name'
    if (!form.email.trim()) next.email = 'Enter your email address'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      next.email = 'Enter a valid email address'
    if (!form.institution.trim()) next.institution = 'Enter your institution or organisation'
    if (!form.projectTitle.trim()) next.projectTitle = 'Enter your project title'
    if (!form.purpose.trim()) next.purpose = 'Enter the purpose of your research'
    else if (form.purpose.trim().length < 30) next.purpose = 'Use at least 30 characters'
    if (!form.datasetIds.length) next.datasetIds = 'Select at least one dataset'
    if (form.shareOnHome) {
      if (!form.publicTitle.trim()) next.publicTitle = 'Enter a public title'
      if (!form.publicDescription.trim()) next.publicDescription = 'Enter a public description'
      else if (form.publicDescription.trim().length < 30)
        next.publicDescription = 'Use at least 30 characters'
    }

    setErrors(next)
    const firstInvalid = (Object.keys(next) as Array<keyof FormState>)[0]
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus()
      return
    }

    setSubmitError(null)
    setConfirmOpen(true)
  }

  async function handleConfirm() {
    setSubmitting(true)
    setSubmitError(null)
    try {
      await researchRequestRepo.create({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        institution: form.institution.trim(),
        projectTitle: form.projectTitle.trim(),
        purpose: form.purpose.trim(),
        datasetIds: form.datasetIds,
        shareOnHome: form.shareOnHome,
        publicTitle: form.shareOnHome ? form.publicTitle.trim() : undefined,
        publicDescription: form.shareOnHome ? form.publicDescription.trim() : undefined,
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

        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <Input
            id="request-full-name"
            label="Full name (required)"
            autoComplete="name"
            required
            value={form.fullName}
            onChange={(event) => update('fullName', event.target.value)}
            error={errors.fullName}
          />
          <Input
            id="request-email"
            label="Email (required)"
            type="email"
            autoComplete="email"
            required
            value={form.email}
            onChange={(event) => update('email', event.target.value)}
            error={errors.email}
          />
          <Input
            id="request-institution"
            label="Institution or organisation (required)"
            autoComplete="organization"
            required
            value={form.institution}
            onChange={(event) => update('institution', event.target.value)}
            error={errors.institution}
          />
          <Input
            id="request-project-title"
            label="Project title (required)"
            required
            value={form.projectTitle}
            onChange={(event) => update('projectTitle', event.target.value)}
            error={errors.projectTitle}
          />

          <div>
            <label
              htmlFor="request-purpose"
              className="mb-1 block text-xs font-medium text-soft-sea-glass"
            >
              Purpose of the research (required)
            </label>
            <textarea
              id="request-purpose"
              rows={5}
              required
              minLength={30}
              value={form.purpose}
              onChange={(event) => update('purpose', event.target.value)}
              aria-invalid={errors.purpose ? true : undefined}
              aria-describedby={
                errors.purpose
                  ? 'request-purpose-hint request-purpose-error'
                  : 'request-purpose-hint'
              }
              className={`min-h-11 w-full rounded-[10px] border ${
                errors.purpose ? 'border-warm-copper' : 'border-atmospheric-teal'
              } bg-forest-shadow/70 px-3 py-2 text-sm text-paper placeholder:text-soft-sea-glass`}
            />
            <p id="request-purpose-hint" className="mt-1 text-[11px] text-soft-sea-glass">
              Explain what you will study and why you need this data.
            </p>
            {errors.purpose ? (
              <p id="request-purpose-error" role="alert" className="mt-1 text-[11px] text-warm-copper">
                {errors.purpose}
              </p>
            ) : null}
          </div>

          <fieldset
            id="request-datasets"
            tabIndex={-1}
            aria-required="true"
            aria-invalid={errors.datasetIds ? true : undefined}
            aria-describedby={errors.datasetIds ? 'request-datasets-error' : undefined}
          >
            <legend className="mb-2 text-xs font-medium text-soft-sea-glass">
              Datasets requested (required)
            </legend>
            <div className="space-y-2">
              {catalogue.map((dataset) => (
                <label
                  key={dataset.id}
                  htmlFor={`dataset-${dataset.id}`}
                  className="flex items-start gap-2 text-sm text-paper"
                >
                  <input
                    id={`dataset-${dataset.id}`}
                    type="checkbox"
                    checked={form.datasetIds.includes(dataset.id)}
                    onChange={() => toggleDataset(dataset.id)}
                    className="mt-0.5 h-4 w-4 accent-electric-emerald"
                  />
                  <span>{dataset.name}</span>
                </label>
              ))}
            </div>
            {errors.datasetIds ? (
              <p id="request-datasets-error" role="alert" className="mt-1 text-[11px] text-warm-copper">
                {errors.datasetIds}
              </p>
            ) : null}
          </fieldset>

          <div className="space-y-4">
            <div>
              <div className="flex items-start gap-2">
                <input
                  id="request-share-on-home"
                  type="checkbox"
                  checked={form.shareOnHome}
                  onChange={(event) => toggleSharing(event.target.checked)}
                  aria-describedby="request-share-on-home-warning"
                  className="mt-0.5 h-4 w-4 accent-electric-emerald"
                />
                <label htmlFor="request-share-on-home" className="text-sm text-paper">
                  I agree to show my email and what I requested on Research home, so other
                  researchers can contact me.
                </label>
              </div>
              <p id="request-share-on-home-warning" className="mt-1 text-[11px] text-warm-copper">
                Once you submit this request you cannot take this back. Leave this unticked if you
                do not want your email shown.
              </p>
            </div>

            {form.shareOnHome ? (
              <>
                <Input
                  id="request-public-title"
                  label="Public title (required)"
                  required
                  value={form.publicTitle}
                  onChange={(event) => update('publicTitle', event.target.value)}
                  error={errors.publicTitle}
                />

                <div>
                  <label
                    htmlFor="request-public-description"
                    className="mb-1 block text-xs font-medium text-soft-sea-glass"
                  >
                    Public description (required)
                  </label>
                  <textarea
                    id="request-public-description"
                    rows={4}
                    required
                    minLength={30}
                    value={form.publicDescription}
                    onChange={(event) => update('publicDescription', event.target.value)}
                    aria-invalid={errors.publicDescription ? true : undefined}
                    aria-describedby={
                      errors.publicDescription
                        ? 'request-public-description-hint request-public-description-error'
                        : 'request-public-description-hint'
                    }
                    className={`min-h-11 w-full rounded-[10px] border ${
                      errors.publicDescription ? 'border-warm-copper' : 'border-atmospheric-teal'
                    } bg-forest-shadow/70 px-3 py-2 text-sm text-paper placeholder:text-soft-sea-glass`}
                  />
                  <p
                    id="request-public-description-hint"
                    className="mt-1 text-[11px] text-soft-sea-glass"
                  >
                    This is shown to other researchers. Do not include personal details.
                  </p>
                  {errors.publicDescription ? (
                    <p
                      id="request-public-description-error"
                      role="alert"
                      className="mt-1 text-[11px] text-warm-copper"
                    >
                      {errors.publicDescription}
                    </p>
                  ) : null}
                </div>

                <p className="text-xs text-soft-sea-glass">
                  Your email shown to other researchers:{' '}
                  {form.email.trim() || 'Your email (enter it above)'}
                </p>
              </>
            ) : null}
          </div>

          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit request'}
          </Button>
        </form>
      </Panel>

      <Modal
        open={confirmOpen}
        title="Submit this request?"
        onClose={() => setConfirmOpen(false)}
      >
        <div className="space-y-3 text-sm text-soft-sea-glass">
          <p>
            Project: <span className="text-paper">{form.projectTitle}</span>
          </p>
          <p>
            Datasets requested: <span className="text-paper">{form.datasetIds.length}</span>
          </p>
          {form.shareOnHome ? (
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
            {submitting ? 'Submitting…' : 'Yes, submit'}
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
