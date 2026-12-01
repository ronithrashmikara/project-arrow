import type { ButtonHTMLAttributes, ReactNode } from 'react'

export function Button({
  variant = 'secondary',
  icon,
  children,
  className = '',
  ...rest
}: {
  variant?: 'primary' | 'secondary' | 'ghost'
  icon?: ReactNode
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const base =
    'inline-flex h-11 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold transition-colors'
  const styles = {
    primary:
      'bg-electric-emerald text-midnight shadow-[0_0_24px_rgba(43,227,139,0.28)] hover:bg-fresh-emerald',
    secondary:
      'border border-mountain-teal bg-forest-shadow/55 text-soft-sea-glass hover:border-misty-blue-teal hover:text-paper',
    ghost: 'text-luminous-mint hover:bg-forest-shadow/50',
  }[variant]

  return (
    <button type="button" className={`${base} ${styles} ${className}`} {...rest}>
      {icon ? (
        <span aria-hidden="true" className="text-[15px] leading-none">
          {icon}
        </span>
      ) : null}
      {children}
    </button>
  )
}