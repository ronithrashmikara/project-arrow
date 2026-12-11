import { useEffect, useId, useRef, type ReactNode } from 'react'

export function Modal({
  open,
  title,
  children,
  onClose,
  dismissible = true,
}: {
  open: boolean
  title: string
  children: ReactNode
  onClose: () => void
  dismissible?: boolean
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      if (dialog.open) return
      previouslyFocused.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      dialog.showModal()
      const target = dialog.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      ;(target ?? dialog).focus()
    } else if (dialog.open) {
      dialog.close()
      previouslyFocused.current?.focus()
      previouslyFocused.current = null
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (event: Event) => {
      event.preventDefault()
      if (dismissible) onClose()
    }

    const handleClick = (event: MouseEvent) => {
      if (!dismissible || event.target !== dialog) return
      const rect = dialog.getBoundingClientRect()
      const outside =
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      if (outside) onClose()
    }

    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('click', handleClick)

    return () => {
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('click', handleClick)
    }
  }, [dismissible, onClose])

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100svh-2rem)] w-[calc(100%-2rem)] max-w-[28rem] overflow-y-auto rounded-[10px] border border-mountain-teal bg-gradient-to-b from-forest-shadow/90 to-deep-forest/95 px-5 py-5 text-paper shadow-[0_12px_32px_rgba(4,10,5,0.45)] backdrop-blur-sm [&::backdrop]:bg-midnight/70"
    >
      <h2 id={titleId} className="text-sm font-semibold text-paper">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </dialog>
  )
}
