import * as Icons from 'lucide-react'
import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import type { IconName } from '@/core/types'
import { cn } from '@/core/functions/class-name'
import {
  ICON_CATEGORIES,
  ICON_CATEGORY_ORDER,
  isRenderableIcon,
} from './icon-categories'

const SEARCH_LIMIT = 96

function iconComponentForKey(key: IconName) {
  return Icons[key]
}

export type IconPickerProps = {
  value?: IconName | ''
  onChange: (icon: IconName | '') => void
  className?: string
}

export function IconPicker({ value, onChange, className }: IconPickerProps) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>(ICON_CATEGORY_ORDER[0]!)

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const isSearching = normalizedQuery.length > 0

  const searchResults = useMemo(() => {
    if (!isSearching) return []
    return (Object.keys(Icons) as IconName[])
      .filter(isRenderableIcon)
      .filter((name) => name.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, SEARCH_LIMIT)
  }, [isSearching, normalizedQuery])

  const gridIcons = isSearching
    ? searchResults
    : (ICON_CATEGORIES[category]?.icons ?? [])

  const hasMoreResults = isSearching && searchResults.length === SEARCH_LIMIT

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <label className="flex items-center gap-2 rounded-xl border border-black/10 bg-white/40 px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-cyan-300/70 dark:border-white/15 dark:bg-white/5">
        <Search aria-hidden="true" className="size-4 shrink-0 text-[#151A21]/45 dark:text-white/45" />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar ícone..."
          className="w-full border-none bg-transparent text-[#151A21] placeholder:text-[#151A21]/40 focus:outline-none dark:text-white dark:placeholder:text-white/40"
        />
      </label>

      {!isSearching && (
        <div className="flex flex-wrap gap-1.5">
          {ICON_CATEGORY_ORDER.map((key) => {
            const active = key === category
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-transparent bg-[#151A21] text-white dark:bg-white dark:text-[#151A21]'
                    : 'border-black/10 text-[#151A21]/60 hover:bg-white/40 dark:border-white/15 dark:text-white/60 dark:hover:bg-white/10',
                )}
              >
                {ICON_CATEGORIES[key]?.label}
              </button>
            )
          })}
        </div>
      )}

      <div
        role="listbox"
        aria-label="Ícones"
        className="grid max-h-64 gap-1 overflow-y-auto overscroll-contain py-2 [grid-template-columns:repeat(auto-fill,minmax(2.5rem,1fr))]"
      >
        <button
          type="button"
          role="option"
          aria-selected={!value}
          onClick={() => onChange('')}
          title="Sem ícone"
          className={cn(
            'flex aspect-square cursor-pointer items-center justify-center rounded-lg text-[#151A21]/55 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 dark:text-white/60',
            !value
              ? 'bg-[#151A21]/10 dark:bg-white/15'
              : 'hover:bg-white/40 dark:hover:bg-white/10',
          )}
        >
          <X aria-hidden="true" className="size-4" />
        </button>

        {gridIcons.map((name) => {
          const selected = value === name
          const Icon = iconComponentForKey(name)
          return (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={selected}
              title={name}
              onClick={() => onChange(name)}
              className={cn(
                'flex aspect-square cursor-pointer items-center justify-center rounded-lg text-[#151A21]/75 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 dark:text-white/80',
                selected
                  ? 'bg-[#151A21]/10 dark:bg-white/15'
                  : 'hover:bg-white/40 dark:hover:bg-white/10',
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
            </button>
          )
        })}
      </div>

      {hasMoreResults && (
        <p className="text-xs text-[#151A21]/45 dark:text-white/45">
          Refine a busca para ver mais resultados.
        </p>
      )}
    </div>
  )
}