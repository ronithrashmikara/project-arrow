import { useState } from 'react'
import { FormFields } from './AdminUi'
import { request } from '../lib/api'

export default function CreateForm({
  fields, path, prefix, label, transform = (data) => data, onCreated,
  method = 'POST', initialValues, resetOnSuccess = true, successMessage = 'Saved successfully.',
}) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    setPending(true)
    setMessage(null)
    try {
      const data = Object.fromEntries(new FormData(form))
      const body = transform(data)
      const result = await request(path, { method, body })
      if (resetOnSuccess) form.reset()
      if (successMessage) setMessage({ text: successMessage })
      onCreated(result)
    } catch (error) {
      setMessage({ text: error.message, error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid"><FormFields fields={fields} prefix={prefix} initialValues={initialValues} /></div>
      <button className="primary" disabled={pending}>{pending ? 'Saving…' : label}</button>
      {message && <p className={message.error ? 'error' : ''} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </form>
  )
}
