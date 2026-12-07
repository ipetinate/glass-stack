import { Drawer as BaseDrawer } from '@base-ui/react/drawer'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/core/functions/class-name'

const backdropClassName = cn(
  'fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]',
  'transition-opacity duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
  'data-starting-style:opacity-0 data-ending-style:opacity-0',
)

const viewportClassName =
  'fixed inset-0 z-50 flex items-stretch justify-end p-4'

const popupClassName = cn(
  'h-[calc(100dvh-2rem)] w-[24rem] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain',
  'rounded-2xl border border-white/70 bg-white/85 text-[#151A21] shadow-2xl backdrop-blur-xl',
  'outline-none touch-auto',
  'transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
  'data-swiping:duration-0',
  'data-starting-style:[transform:translateX(calc(100%+4rem))]',
  'data-ending-style:[transform:translateX(calc(100%+4rem))]',
  'dark:border-white/15 dark:bg-black/60 dark:text-white',
)

type DrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  className?: string
}

export function Drawer({
  open,
  onOpenChange,
  children,
  className,
}: DrawerProps) {
  return (
    <BaseDrawer.Root
      open={open}
      onOpenChange={onOpenChange}
      swipeDirection="right"
      modal
    >
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop className={backdropClassName} />
        <BaseDrawer.Viewport className={viewportClassName}>
          <BaseDrawer.Popup className={cn(popupClassName, className)}>
            {children}
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  )
}

export function DrawerHeader({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 border-b border-[#151A21]/10 px-5 py-4 dark:border-white/10',
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <DrawerClose />
    </div>
  )
}

export function DrawerTitle({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <BaseDrawer.Title
      className={cn('text-base font-semibold text-[#151A21] dark:text-white', className)}
    >
      {children}
    </BaseDrawer.Title>
  )
}

export function DrawerDescription({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <BaseDrawer.Description
      className={cn(
        'mt-0.5 text-sm text-[#151A21]/60 dark:text-white/55',
        className,
      )}
    >
      {children}
    </BaseDrawer.Description>
  )
}

export function DrawerBody({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('max-h-full min-h-0 overflow-y-auto px-5 py-4', className)}>
      {children}
    </div>
  )
}

export function DrawerFooter({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-3 border-t border-[#151A21]/10 px-5 py-4 dark:border-white/10',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function DrawerClose({
  className,
  onClose,
}: {
  className?: string
  onClose?: () => void
}) {
  return (
    <BaseDrawer.Close
      onClick={onClose}
      aria-label="Fechar"
      className={cn(
        'flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#151A21]/50 transition-colors hover:bg-black/10 hover:text-[#151A21] dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white',
        className,
      )}
    >
      <X aria-hidden="true" className="size-4" />
    </BaseDrawer.Close>
  )
}