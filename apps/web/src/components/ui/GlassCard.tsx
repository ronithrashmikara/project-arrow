import type { ReactNode } from 'react'

export function GlassCard({
  children,
  className = '',
  as: Tag = 'section',
}: {
  children: ReactNode
  className?: string
  as?: 'section' | 'div' | 'article'
}) {
  return <Tag className={`glass-card ${className}`}>{children}</Tag>
}