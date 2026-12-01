export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <p role="status" aria-live="polite" className="py-10 text-center text-sm text-soft-sea-glass">
      <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-mountain-teal border-t-electric-emerald align-[-2px]" />
      {label}…
    </p>
  )
}