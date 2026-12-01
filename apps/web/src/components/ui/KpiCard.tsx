import { GlassCard } from './GlassCard'

export function KpiCard({
  label,
  value,
  unit,
  delta,
  deltaColor = 'text-electric-emerald',
  hairline = 'bg-electric-emerald',
  hint,
}: {
  label: string
  value: string
  unit?: string
  delta?: string
  deltaColor?: string
  hairline?: string
  hint?: string
}) {
  return (
    <GlassCard className="relative overflow-hidden px-4 py-4">
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-[3px] ${hairline}`} />
      <p className="text-xs font-medium tracking-[0.2px] text-soft-sea-glass">{label}</p>
      <p className="mt-2 text-[32px] leading-9 font-semibold text-paper tabular-nums">
        {value}
        {unit ? <span className="ml-1 text-sm font-normal text-soft-sea-glass">{unit}</span> : null}
      </p>
      {delta ? <p className={`mt-1 text-xs font-medium ${deltaColor}`}>{delta}</p> : null}
      {hint ? <p className="mt-1 text-[11px] text-misty-blue-teal">{hint}</p> : null}
    </GlassCard>
  )
}