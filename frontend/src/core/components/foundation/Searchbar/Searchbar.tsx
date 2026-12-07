import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { BackgroundBlur } from '@/core/components/ui/BackgroundBlur'
import { getApplications } from '@/modules/applications-store/api/applications'

const screens = [
  ['Dashboard', '/'], ['File Manager', '/file-manager'], ['Application Store', '/app-store'],
  ['Terminal', '/terminal'], ['Settings', '/settings/general'], ['Profile', '/profile'],
]

export function Searchbar() {
  const [value, setValue] = useState('')
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const query = value.trim()
  const catalog = useQuery({
    queryKey: ['global-search', query],
    queryFn: () => getApplications({ q: query, limit: 5 }),
    enabled: open && query.length >= 2,
    staleTime: 30_000,
  })
  const results = [
    ...screens.filter(([label]) => label.toLowerCase().includes(query.toLowerCase())),
    ...(catalog.data?.data ?? []).map((app) => [app.name, '/app-store/' + encodeURIComponent(app.id)]),
  ]
  const select = (path: string) => {
    setValue('')
    setOpen(false)
    void navigate(path)
  }

  return (
    <BackgroundBlur className="relative z-20 flex w-full items-center px-5 py-10">
      <input
        role="combobox"
        aria-label="Search screens and applications"
        aria-autocomplete="list"
        aria-expanded={open && Boolean(query)}
        aria-controls="global-search-results"
        aria-activedescendant={open && query && results[active] ? 'global-result-' + active : undefined}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setValue(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false)
          if (!query || !open) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setActive(Math.max(0, Math.min(results.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))))
          }
          if (event.key === 'Enter' && results[active]) select(results[active][1])
        }}
        placeholder="Search..."
        className="w-full border-none bg-transparent text-2xl font-light text-[#151A21] placeholder:text-[#151A21]/45 focus:outline-none dark:text-white dark:placeholder:text-white/50"
      />
      {open && query && (
        <ul role="listbox" id="global-search-results" className="absolute inset-x-0 top-full mt-2 rounded-xl bg-white p-2 text-sm text-slate-900 shadow-lg dark:bg-slate-900 dark:text-white">
          {results.map(([label, path], index) => (
            <li role="option" aria-selected={index === active} id={'global-result-' + index} key={path}
              className="cursor-pointer rounded-lg p-2 aria-selected:bg-cyan-500/20"
              onPointerDown={(event) => event.preventDefault()} onClick={() => select(path)}>
              {label}
            </li>
          ))}
          {!results.length && <li role="presentation" className="p-2">{catalog.isFetching ? 'Searching…' : catalog.isError ? 'Catalog unavailable' : 'No results'}</li>}
        </ul>
      )}
    </BackgroundBlur>
  )
}
