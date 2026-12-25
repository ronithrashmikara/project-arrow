import { Link } from 'react-router-dom'

export function PageHeader({ title, description, children }) {
  return (
    <header className="page-header">
      <div><h1>{title}</h1><p>{description}</p></div>
      {children}
    </header>
  )
}

export function PageActions({ children }) {
  return <div className="page-actions">{children}</div>
}

export function ActionLink({ to, primary = false, children }) {
  return <Link to={to} className={primary ? 'action-link action-primary' : 'action-link'}>{children}</Link>
}

export function ResourceNotice({ resource, missing = 'Record not found.' }) {
  if (resource.loading) return <p role="status">Loading…</p>
  if (resource.error) return <p className="error" role="alert">{resource.error} <button onClick={resource.reload}>Retry</button></p>
  return <p className="empty">{missing}</p>
}

export function Panel({ title, children }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>
}

export function Status({ children, warning = false }) {
  return <span className={warning ? 'status warning' : 'status'}>{children}</span>
}

export function DataTable({ resource, columns, empty }) {
  if (resource.loading) return <p role="status">Loading…</p>
  if (resource.error) {
    return <div role="alert" className="error">{resource.error} <button onClick={resource.reload}>Retry</button></div>
  }
  if (!resource.data?.length) return <p className="empty">{empty}</p>
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Data table">
      <table>
        <thead><tr>{columns.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
        <tbody>
          {resource.data.map((row) => (
            <tr key={row.id}>
              {columns.map(({ key, render }) => <td key={key}>{render ? render(row) : (row[key] ?? '—')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function FormFields({ fields, prefix, initialValues = {} }) {
  return fields.map(({ name, label, choices, optional, inputMode, type, min, defaultValue, readOnly }) => {
    const id = `${prefix}-${name}`
    return (
      <label key={name} htmlFor={id}>{label}{optional && ' (optional)'}
        {choices ? (
          <select id={id} name={name} defaultValue={initialValues[name] ?? defaultValue}>
            {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        ) : (
          <input id={id} name={name} required={!optional} inputMode={inputMode} type={type} min={min} readOnly={readOnly} defaultValue={initialValues[name] ?? defaultValue} />
        )}
      </label>
    )
  })
}


export function RecordDetails({ fields }) {
  return (
    <dl className="record-details">
      {fields.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>
      ))}
    </dl>
  )
}
