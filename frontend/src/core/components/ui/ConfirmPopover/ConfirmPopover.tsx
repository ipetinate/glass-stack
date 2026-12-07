import { Popover } from '@base-ui/react/popover'
import type { ReactElement, ReactNode } from 'react'

import { Button } from '@/core/components/ui/Button'
import { cn } from '@/core/functions/class-name'

export type ConfirmPopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  cancelLabel?: ReactNode
  confirmLabel?: ReactNode
  destructive?: boolean
  onConfirm: () => void
  anchor?: Element | null
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  className?: string
  children?: ReactNode
}

const popupClassName = cn(
  'flex w-80 max-w-[calc(100vw-2rem)] origin-[var(--transform-origin)] flex-col gap-2 rounded-2xl border border-white/70 bg-white/90 p-4 text-[#151A21] shadow-2xl backdrop-blur-xl outline-none',
  'dark:border-white/15 dark:bg-black/75 dark:text-white',
  'transition-[transform,opacity] duration-150 ease-out',
  'data-starting-style:scale-[0.96] data-starting-style:opacity-0',
  'data-ending-style:scale-[0.96] data-ending-style:opacity-0',
)

function ConfirmArrow() {
  return (
    <Popover.Arrow className="size-2.5 rotate-45 rounded-[2px] border border-white/70 bg-white dark:border-white/15 dark:bg-black" />
  )
}

export function ConfirmPopover({
  open,
  onOpenChange,
  title,
  description,
  cancelLabel,
  confirmLabel,
  destructive = false,
  onConfirm,
  anchor,
  side = 'bottom',
  align = 'start',
  sideOffset = 10,
  className,
  children,
}: ConfirmPopoverProps) {
  const handleConfirm = () => {
    onOpenChange(false)
    onConfirm()
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {children ? (
        <Popover.Trigger render={children as ReactElement} />
      ) : null}
      <Popover.Portal>
        <Popover.Positioner side={side} align={align} sideOffset={sideOffset} anchor={anchor}>
          <Popover.Popup className={cn(popupClassName, className)}>
            <ConfirmArrow />
            <Popover.Title className="text-sm font-semibold">
              {title}
            </Popover.Title>
            {description ? (
              <Popover.Description className="text-sm text-[#151A21]/65 dark:text-white/65">
                {description}
              </Popover.Description>
            ) : null}
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                {cancelLabel ?? 'Cancel'}
              </Button>
              <Button
                type="button"
                variant={destructive ? 'danger' : 'default'}
                size="sm"
                onClick={handleConfirm}
              >
                {confirmLabel ?? 'Confirm'}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}