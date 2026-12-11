import { useState, type FormEvent } from 'react'
import { Button, ErrorBox, Input, Panel, Pill } from '../../components/ui'
import { PageHeader } from '../../components/PageHeader'
import { researchRequestRepo, type ResearchRequest } from '../../lib/repositories/researchRequestRepository'
import { catalogue } from './catalogue'

type FormState = {
  fullName: string
  email: string
  institution: string
  projectTitle: string
  purpose: string
  datasetIds: string[]
}

type FormErrors = Partial<Record<keyof FormState, string>>

const EMPTY_FORM: FormState = {
  fullName: '',
  email: '',
  institution: '',
  projectTitle: '',
  purpose: '',
  datasetIds: [],
}

const FIELD_IDS: Record<keyof FormState, string> = {
  fullName: 'request-full-name',
  email: 'request-email',
  institution: 'request-institution',
  projectTitle: 'request-project-title',
  purpose: 'request-purpose',
  datasetIds: 'request-datasets',
}

export default function RequestAccessPage() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<FormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [created, setCreated] = useState<ResearchRequest | null>(null)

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

    setErrors(next)
    const firstInvalid = (Object.keys(next) as Array<keyof FormState>)[0]
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus()
      return
    }

    setSubmitting(true)
    setSubmitError(null)
    try {
      const request = await researchRequestRepo.create({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        institution: form.institution.trim(),
        projectTitle: form.projectTitle.trim(),
        purpose: form.purpose.trim(),
        datasetIds: form.datasetIds,
      })
      setCreated(request)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Could not submit the request.')
    } finally {
      setSubmitting(false)
    }
  }

  function resetForm() {
    setForm(EMPTY_FORM)
    setErrors({})
    setSubmitError(null)
    setCreated(null)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Request access"
        subtitle="Tell us who you are and what you need. Requests are reviewed before any data is released."
      />

      {created ? (
        <Panel title="Request submitted">
          <div className="space-y-4 text-sm text-soft-sea-glass">
            <p>
              Reference <span className="font-mono text-paper">{created.id}</span>
            </p>
            <p className="flex items-center gap-2">
              Status <Pill tone="gold">{created.status}</Pill>
            </p>
            <Button onClick={resetForm}>Submit another request</Button>
          </div>
        </Panel>
      ) : (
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

            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit request'}
            </Button>
          </form>
        </Panel>
      )}
    </div>
  )
}
