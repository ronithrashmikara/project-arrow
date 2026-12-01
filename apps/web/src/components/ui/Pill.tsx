import type { ReactNode } from 'react'

export function Pill({
  children,
  tone = 'mint',
  icon,
}: {
  children: ReactNode
  tone?: 'mint' | 'copper' | 'gold'
  icon?: ReactNode
}) {
  const tones = {
    mint: 'border-mountain-teal bg-forest-shadow/60 text-luminous-mint',
    copper: 'border-warm-copper/60 bg-warm-copper/10 text-warm-copper',
    gold: 'border-sunset-gold/50 bg-sunset-gold/10 text-sunset-gold',
  }[tone]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-medium ${tones}`}
    >
      {icon ? (
        <span aria-hidden="true" className="text-[11px]">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  )
}