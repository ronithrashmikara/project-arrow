export function LockBadge({ label = 'Suppressed (k < 5)' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-pill border border-warm-copper/60 bg-warm-copper/10 px-2.5 py-1 text-[11px] font-medium text-warm-copper">
      <span aria-hidden="true">🔒</span>
      {label}
    </span>
  )
}