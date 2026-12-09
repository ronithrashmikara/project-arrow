import { useState } from 'react'
import { FormFields } from './AdminUi'
import { request } from '../lib/api'

export default function CreateForm({ fields, path, prefix, label, transform = (data) => data, onCreated }) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    setPending(true)
    setMessage(null)
    try {
      const data = Object.fromEntries(new FormData(form))
      await request(path, { method: 'POST', body: transform(data) })
      form.reset()
      setMessage({ text: 'Saved successfully.' })
      onCreated()
    } catch (error) {
      setMessage({ text: error.message, error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid"><FormFields fields={fields} prefix={prefix} /></div>
      <button className="primary" disabled={pending}>{pending ? 'Saving…' : label}</button>
      {message && <p className={message.error ? 'error' : ''} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </form>
  )
}
