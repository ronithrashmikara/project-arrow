import type { ReactNode } from 'react'
import { GlassCard } from './GlassCard'

export function KpiCard({
  label,
  value,
  unit,
  delta,
  deltaLabel,
  deltaColor = 'text-electric-emerald',
  hairline = 'bg-electric-emerald',
  hint,
  badge,
}: {
  label: string
  value: string
  unit?: string
  delta?: string
  deltaLabel?: string
  deltaColor?: string
  hairline?: string
  hint?: string
  badge?: ReactNode
}) {
  return (
    <GlassCard className="relative overflow-hidden px-4 py-4">
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-[3px] ${hairline}`} />
      <p className="text-xs font-medium tracking-[0.2px] text-soft-sea-glass">{label}</p>
      <p className="mt-2 text-[32px] leading-9 font-semibold text-paper tabular-nums">
        {value}
        {unit ? <span className="ml-1 text-sm font-normal text-soft-sea-glass">{unit}</span> : null}
      </p>
      {delta ? (
        <p className={`mt-1 text-xs font-medium ${deltaColor}`}>
          {deltaLabel ? <span className="sr-only">{deltaLabel} </span> : null}
          {delta}
        </p>
      ) : null}
      {hint ? <p className="mt-1 text-[11px] text-soft-sea-glass">{hint}</p> : null}
      {badge ? <div className="mt-3">{badge}</div> : null}
    </GlassCard>
  )
}