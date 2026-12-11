import type { ReactNode } from 'react'
import { GlassCard } from './GlassCard'

export function Panel({
  title,
  description,
  actions,
  children,
  className = '',
  bodyClassName = '',
}: {
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <GlassCard className={`flex flex-col overflow-hidden ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-paper">{title}</h2>
          {description ? (
            <p className="mt-1 text-xs leading-[18px] text-soft-sea-glass">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      <div className={`px-5 pt-1 pb-5 ${bodyClassName}`}>{children}</div>
    </GlassCard>
  )
}