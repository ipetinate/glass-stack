import { Tooltip } from '@base-ui/react/tooltip'

import { cn } from '@/core/functions/class-name'

import {
  TERMINAL_BACKGROUND_PRESETS,
  type TerminalBackgroundPreset,
} from '../backgrounds'

type BackgroundPickerProps = {
  value: string
  onChange: (background: string) => void
  className?: string
}

const transparentSwatchStyle = {
  backgroundImage:
    'linear-gradient(45deg, rgba(0,0,0,0.14) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.14) 75%), linear-gradient(45deg, rgba(0,0,0,0.14) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.14) 75%)',
  backgroundSize: '10px 10px',
  backgroundPosition: '0 0, 5px 5px',
} as const

export function BackgroundPicker({
  value,
  onChange,
  className,
}: BackgroundPickerProps) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {TERMINAL_BACKGROUND_PRESETS.map((preset) => (
        <BackgroundSwatch
          key={preset.id}
          preset={preset}
          selected={value === preset.id}
          onClick={() => onChange(preset.id)}
        />
      ))}
    </div>
  )
}

function TransparentX() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <span className="absolute h-px w-6 -rotate-45 rounded bg-black/45 dark:bg-white/60" />
      <span className="absolute h-px w-6 rotate-45 rounded bg-black/45 dark:bg-white/60" />
    </span>
  )
}

function BackgroundSwatch({
  preset,
  selected,
  onClick,
}: {
  preset: TerminalBackgroundPreset
  selected: boolean
  onClick: () => void
}) {
  const transparent = preset.value === 'transparent'

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <button
            type="button"
            aria-label={preset.label}
            aria-pressed={selected}
            onClick={onClick}
            className={cn(
              'relative size-9 rounded-xl border transition-all',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70',
              selected
                ? 'scale-105 border-cyan-400/80 ring-2 ring-cyan-300/70'
                : 'border-black/10 hover:scale-105 hover:border-black/20 dark:border-white/15 dark:hover:border-white/30',
            )}
            style={
              transparent
                ? transparentSwatchStyle
                : { backgroundColor: preset.value }
            }
          >
            {transparent ? <TransparentX /> : null}
          </button>
        }
      />
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" align="center" sideOffset={6}>
          <Tooltip.Popup className="z-[60] flex items-center gap-2 rounded-lg border border-white/70 bg-white/90 px-2.5 py-1.5 text-xs font-medium text-[#151A21] shadow-xl backdrop-blur-xl outline-none transition-[transform,opacity] duration-150 ease-out dark:border-white/15 dark:bg-black/80 dark:text-white data-starting-style:scale-[0.95] data-starting-style:opacity-0 data-ending-style:scale-[0.95] data-ending-style:opacity-0">
            <span
              aria-hidden="true"
              className="size-3 shrink-0 rounded-full border border-black/10 dark:border-white/20"
              style={{
                backgroundColor: transparent
                  ? 'transparent'
                  : preset.value,
                backgroundImage: transparent
                  ? 'linear-gradient(45deg, rgba(0,0,0,0.2) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.2) 75%), linear-gradient(45deg, rgba(0,0,0,0.2) 25%, transparent 25%, transparent 75%, rgba(0,0,0,0.2) 75%)'
                  : undefined,
                backgroundSize: transparent ? '6px 6px' : undefined,
                backgroundPosition: transparent ? '0 0, 3px 3px' : undefined,
              }}
            />
            <span className="whitespace-nowrap">
              {preset.label}
              {transparent ? ' – no color' : ` (${preset.value})`}
            </span>
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}