import type { ReactNode } from 'react'

export function Footnote({ children }: { children: ReactNode }) {
  return <p className="text-[11px] leading-4 text-soft-sea-glass">{children}</p>
}