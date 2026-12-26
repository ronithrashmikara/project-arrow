import type { InputHTMLAttributes } from 'react'

export function Input({
  label,
  id,
  hint,
  error,
  className = '',
  ...rest
}: {
  label: string
  id: string
  hint?: string
  error?: string
  className?: string
} & InputHTMLAttributes<HTMLInputElement>) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const borderClass = error ? 'border-warm-copper' : 'border-misty-blue-teal'

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-soft-sea-glass">
        {label}
      </label>
      <input
        {...rest}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`h-11 w-full rounded-[10px] border ${borderClass} bg-forest-shadow/60 px-3 text-sm text-paper placeholder:text-soft-sea-glass disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      />
      {hint ? (
        <p id={hintId} className="mt-1 text-[11px] text-soft-sea-glass">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-[11px] text-warm-copper">
          {error}
        </p>
      ) : null}
    </div>
  )
}
