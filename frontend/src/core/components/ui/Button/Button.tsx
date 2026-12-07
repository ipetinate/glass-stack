import type { ButtonHTMLAttributes, PropsWithChildren } from 'react'

import { cn } from '@/core/functions/class-name'

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: 'sm' | 'md' | 'lg'
  variant?: 'default' | 'ghost' | 'danger'
}

const variantStyles = {
  default:
    'border border-black/10 bg-white/30 text-[#151A21]/80 shadow-sm backdrop-blur-md hover:bg-white/50 dark:border-white/15 dark:bg-white/10 dark:text-white/90 dark:hover:bg-white/15',
  ghost:
    'border border-transparent bg-transparent text-[#151A21]/70 hover:bg-white/10 dark:text-white/80 dark:hover:bg-white/10',
  danger:
    'border border-rose-500/40 bg-rose-500/15 text-rose-600 hover:bg-rose-500/25 dark:border-rose-400/40 dark:bg-rose-400/15 dark:text-rose-300 dark:hover:bg-rose-400/25',
} as const

export function Button({ children, className, size = 'md', variant = 'default', ...props }: PropsWithChildren<ButtonProps>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'min-h-9 px-3 text-sm' : size === 'lg' ? 'min-h-12 px-5 text-base' : 'min-h-10 px-4 text-sm',
        variantStyles[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}
