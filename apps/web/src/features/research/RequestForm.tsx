import { useState, type FormEvent } from 'react'
import { Button, Input } from '../../components/ui'
import { catalogue } from './catalogue'

export type RequestFormValues = {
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

type FormErrors = Partial<Record<keyof RequestFormValues, string>>

const EMPTY_FORM: RequestFormValues = {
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

const FIELD_IDS: Record<keyof RequestFormValues, string> = {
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

type RequestFormProps = {
  initialValues?: Partial<RequestFormValues>
  onSubmit: (values: RequestFormValues) => void | Promise<void>
  submitLabel: string
  sharingLocked?: boolean
  disabled?: boolean
}

export function RequestForm({
  initialValues,
  onSubmit,
  submitLabel,
  sharingLocked = false,
  disabled = false,
}: RequestFormProps) {
  const [form, setForm] = useState<RequestFormValues>({
    ...EMPTY_FORM,
    ...initialValues,
    datasetIds: initialValues?.datasetIds ?? EMPTY_FORM.datasetIds,
  })
  const [errors, setErrors] = useState<FormErrors>({})

  function update<K extends keyof RequestFormValues>(key: K, value: RequestFormValues[K]) {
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
    if (sharingLocked) return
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
    const firstInvalid = (Object.keys(next) as Array<keyof RequestFormValues>)[0]
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus()
      return
    }

    await onSubmit({
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      institution: form.institution.trim(),
      projectTitle: form.projectTitle.trim(),
      purpose: form.purpose.trim(),
      datasetIds: form.datasetIds,
      shareOnHome: form.shareOnHome,
      publicTitle: form.publicTitle.trim(),
      publicDescription: form.publicDescription.trim(),
    })
  }

  return (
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
              disabled={sharingLocked}
              onChange={(event) => toggleSharing(event.target.checked)}
              aria-describedby="request-share-on-home-warning"
              className="mt-0.5 h-4 w-4 accent-electric-emerald"
            />
            <label htmlFor="request-share-on-home" className="text-sm text-paper">
              I agree to show my email and what I requested on Research home, so other
              researchers can contact me.
            </label>
          </div>
          {sharingLocked ? (
            <p className="mt-1 text-[11px] text-soft-sea-glass">
              The sharing choice is locked after you submit.
            </p>
          ) : null}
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

      <Button type="submit" variant="primary" disabled={disabled}>
        {submitLabel}
      </Button>
    </form>
  )
}
