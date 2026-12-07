import { Tooltip } from '@base-ui/react/tooltip'
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Check,
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  File,
  FileText,
  Folder,
  FolderCog,
  FolderDown,
  FolderKey,
  FolderPlus,
  GripVertical,
  HardDrive,
  Home,
  Image,
  Library,
  ListFilter,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ChangeEvent, DragEvent, MouseEvent, ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { Window } from '@/core/components/foundation/Window'
import {
  ContextMenu,
  type ContextMenuItem,
} from '@/core/components/ui/context-menu'
import { cn } from '@/core/functions/class-name'
import { useUnsavedChanges } from '@/core/hooks/useUnsavedChanges'
import {
  createFolder,
  copyWithProgress,
  deleteFile,
  fileContentURL,
  getFileManagerPreferences,
  getDirectorySize,
  listFiles,
  listLocations,
  readTextPreview,
  renameFile,
  saveFileManagerPreferences,
  transferFile,
  uploadFile,
  type FileEntry,
  type FileLocation,
  type DirectorySize,
} from '../../api/files'

const iconBase = '/images/file-manager/'
const imageExtensions = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'svg',
  'bmp',
])
const videoExtensions = new Set(['mp4', 'webm', 'mov', 'm4v'])
const audioExtensions = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a'])
const textExtensions = new Set([
  'txt',
  'md',
  'json',
  'csv',
  'log',
  'yaml',
  'yml',
  'xml',
  'html',
  'css',
  'js',
  'jsx',
  'ts',
  'tsx',
  'go',
  'py',
  'sh',
  'toml',
  'ini',
])

type FileSettings = {
  showHidden: boolean
  foldersFirst: boolean
  sortOrder:
    'name-asc' | 'name-desc' | 'modified-desc' | 'modified-asc' | 'size-desc'
}
type ExplorerLocation = { directoryPath: string; selectedPath: string | null }
type ExplorerHistory = { items: ExplorerLocation[]; index: number }
type SidebarIcon =
  | 'folder'
  | 'root'
  | 'home'
  | 'downloads'
  | 'documents'
  | 'media'
  | 'drive'
  | 'star'
  | 'archive'
  | 'code'
type SidebarItem = FileLocation & {
  icon: SidebarIcon
  visible: boolean
  addedAt: number
}
const sidebarIconOptions: {
  id: SidebarIcon
  label: string
  Icon: LucideIcon
}[] = [
  { id: 'folder', label: 'Folder', Icon: Folder },
  { id: 'root', label: 'Root', Icon: FolderKey },
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'downloads', label: 'Downloads', Icon: FolderDown },
  { id: 'documents', label: 'Documents', Icon: FileText },
  { id: 'media', label: 'Media', Icon: Image },
  { id: 'drive', label: 'Drive', Icon: HardDrive },
  { id: 'star', label: 'Favorite', Icon: Star },
  { id: 'archive', label: 'Archive', Icon: Archive },
  { id: 'code', label: 'Code', Icon: Code2 },
]
function defaultSidebarIcon(kind: string): SidebarIcon {
  if (kind === 'root') return 'root'
  if (kind === 'home') return 'home'
  if (kind === 'downloads') return 'downloads'
  if (kind === 'documents') return 'documents'
  if (kind === 'media') return 'media'
  if (kind === 'device') return 'drive'
  return 'folder'
}
function hydrateSidebarItems(
  saved: unknown,
  locations: FileLocation[],
): SidebarItem[] {
  const seen = new Set<string>()
  const persisted = Array.isArray(saved)
    ? saved.filter((item): item is SidebarItem => {
        if (
          !item ||
          typeof item.path !== 'string' ||
          !item.path.startsWith('/') ||
          typeof item.name !== 'string' ||
          typeof item.kind !== 'string' ||
          typeof item.visible !== 'boolean' ||
          seen.has(item.path)
        )
          return false
        seen.add(item.path)
        item.icon = sidebarIconOptions.some((option) => option.id === item.icon)
          ? item.icon
          : defaultSidebarIcon(item.kind)
        item.addedAt = Number.isFinite(item.addedAt) ? item.addedAt : 0
        return true
      })
    : []
  return [
    ...persisted,
    ...locations
      .filter((item) => !seen.has(item.path))
      .map((item) => ({
        ...item,
        icon: defaultSidebarIcon(item.kind),
        visible: true,
        addedAt: 0,
      })),
  ]
}
const defaultSettings: FileSettings = {
  showHidden: false,
  foldersFirst: true,
  sortOrder: 'name-asc',
}
function extension(name: string) {
  return name.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : ''
}
function fileIcon(entry: FileEntry) {
  if (entry.kind === 'directory') return `${iconBase}folder.png`
  const ext = extension(entry.name)
  if (
    imageExtensions.has(ext) ||
    videoExtensions.has(ext) ||
    audioExtensions.has(ext)
  )
    return `${iconBase}media-file.png`
  if (textExtensions.has(ext) || entry.mimeType?.startsWith('text/'))
    return `${iconBase}text-file.png`
  return `${iconBase}unknown-file.png`
}
function joinPath(parent: string, name: string) {
  return `${parent === '/' ? '' : parent}/${name}`
}
function formatSize(size: number) {
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'File operation failed.'
}

function FilePreview({ entry }: { entry: FileEntry }) {
  const [text, setText] = useState('')
  const [textError, setTextError] = useState(false)
  const ext = extension(entry.name)
  const isText = textExtensions.has(ext) || entry.mimeType?.startsWith('text/')

  useEffect(() => {
    if (!isText || entry.kind !== 'file') return
    let active = true
    readTextPreview(entry.path)
      .then((content) => {
        if (active) {
          setText(content)
          setTextError(false)
        }
      })
      .catch(() => {
        if (active) setTextError(true)
      })
    return () => {
      active = false
    }
  }, [entry.path, entry.kind, isText])

  if (entry.kind === 'directory')
    return (
      <img src={fileIcon(entry)} alt="" className="size-32 object-contain" />
    )
  if (imageExtensions.has(ext))
    return (
      <img
        src={fileContentURL(entry.path)}
        alt={`Preview of ${entry.name}`}
        className="max-h-full max-w-full object-contain"
      />
    )
  if (videoExtensions.has(ext))
    return (
      <video
        src={fileContentURL(entry.path)}
        controls
        className="max-h-full max-w-full"
      />
    )
  if (audioExtensions.has(ext))
    return (
      <audio src={fileContentURL(entry.path)} controls className="w-full" />
    )
  if (ext === 'pdf')
    return (
      <iframe
        title={`Preview of ${entry.name}`}
        src={fileContentURL(entry.path)}
        className="h-full w-full border-0"
      />
    )
  if (isText)
    return textError ? (
      <p className="text-sm opacity-60">Preview unavailable.</p>
    ) : (
      <pre className="h-full w-full overflow-auto whitespace-pre-wrap break-words p-3 text-xs text-left">
        {text || 'Loading preview...'}
      </pre>
    )
  return <img src={fileIcon(entry)} alt="" className="size-32 object-contain" />
}

function ButtonTooltip({
  label,
  children,
  side = 'top',
}: {
  label: string
  children: ReactElement
  side?: 'top' | 'bottom'
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger delay={0} render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={6} className="z-50">
          <Tooltip.Popup className="rounded-lg border border-white/30 bg-white/90 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-[#151A21] shadow-lg backdrop-blur-xl dark:border-white/10 dark:bg-[#151A21]/90 dark:text-white">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function PathCopyButton({
  path,
  copied,
  onCopy,
}: {
  path: string
  copied: boolean
  onCopy: (path: string) => void
}) {
  return (
    <ButtonTooltip label={copied ? 'Copied' : 'Copy path'}>
      <button
        type="button"
        aria-label={copied ? 'Path copied' : 'Copy path'}
        onClick={() => onCopy(path)}
        className={cn(
          'inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10',
          copied && 'text-green-600 dark:text-green-400',
        )}
      >
        {copied ? (
          <Check className="size-3.5" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </button>
    </ButtonTooltip>
  )
}

function DetailsPanel({
  entry,
  onClose,
  onCopy,
  onCopyPath,
  pathCopied,
  onDelete,
}: {
  entry: FileEntry
  onClose: () => void
  onCopy: () => void
  onCopyPath: (path: string) => void
  pathCopied: boolean
  onDelete: () => void
}) {
  const [directorySize, setDirectorySize] = useState<DirectorySize | null>(null)
  const [sizeError, setSizeError] = useState(false)
  useEffect(() => {
    if (entry.kind !== 'directory') return
    let active = true
    getDirectorySize(entry.path)
      .then((size) => {
        if (active) setDirectorySize(size)
      })
      .catch(() => {
        if (active) setSizeError(true)
      })
    return () => {
      active = false
    }
  }, [entry.path, entry.kind])
  const rows = [
    ['Name', entry.name],
    [
      'Type',
      entry.kind === 'directory'
        ? 'Folder'
        : entry.kind === 'symlink'
          ? 'Symbolic link'
          : entry.mimeType || 'File',
    ],
    [
      'Format',
      entry.kind === 'directory'
        ? 'Folder'
        : extension(entry.name).toUpperCase() || 'Unknown',
    ],
    [
      'Size',
      entry.kind === 'directory'
        ? sizeError
          ? 'Unavailable'
          : directorySize
            ? `${directorySize.partial ? 'At least ' : ''}${formatSize(directorySize.bytes)}`
            : 'Calculating...'
        : formatSize(entry.size),
    ],
    ...(entry.kind === 'directory' && directorySize
      ? [
          [
            'Contains',
            `${directorySize.files.toLocaleString()} files, ${directorySize.folders.toLocaleString()} folders${directorySize.partial ? ' (partial)' : ''}`,
          ],
        ]
      : []),
    ['Modified', new Date(entry.modifiedAt).toLocaleString()],
    ['Permissions', entry.mode],
    ['Path', entry.path],
  ]
  return (
    <aside
      aria-label="File details"
      className="flex h-full min-h-0 w-[34%] min-w-64 flex-col overflow-hidden rounded-2xl border border-black/5 bg-black/5 dark:border-white/5 dark:bg-black/30 max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-full"
    >
      <div className="flex h-[60%] shrink-0 flex-col overflow-hidden border-b border-black/10 dark:border-white/10">
        <div className="flex h-12 shrink-0 items-center justify-between px-4">
          <h3 className="truncate text-sm font-semibold">Preview</h3>
          <ButtonTooltip label="Close details">
            <button
              type="button"
              aria-label="Close details"
              onClick={onClose}
              className="rounded-md p-1 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="size-4" />
            </button>
          </ButtonTooltip>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
          <FilePreview entry={entry} />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <h4 className="mb-4 shrink-0 text-sm font-semibold">Details</h4>
        <dl className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-6 text-xs">
          {rows.map(([label, value]) => (
            <div
              key={label}
              className="grid grid-cols-[80px_minmax(0,1fr)] gap-2"
            >
              <dt className="opacity-55">{label}</dt>
              <dd className="min-w-0 break-all font-medium">
                {label === 'Path' ? (
                  <span className="flex items-start gap-1">
                    <span className="min-w-0 break-all">{value}</span>
                    <PathCopyButton
                      path={entry.path}
                      copied={pathCopied}
                      onCopy={onCopyPath}
                    />
                  </span>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 flex shrink-0 flex-wrap justify-end gap-2 border-t border-black/10 pt-4 dark:border-white/10">
          <button
            type="button"
            title="Copy file or folder"
            onClick={onCopy}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
          >
            <Copy className="size-4" />
            Copy
          </button>
          {entry.kind === 'file' && (
            <a
              href={fileContentURL(entry.path, true)}
              download={entry.name}
              title="Download file"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
            >
              <Download className="size-4" />
              Download
            </a>
          )}
          <button
            type="button"
            title="Delete file or folder"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
          >
            <Trash2 className="size-4" />
            Delete
          </button>
        </div>
      </div>
    </aside>
  )
}

export function FileManagerPage() {
  const navigate = useNavigate()
  const { confirmClose } = useUnsavedChanges({ scope: 'File Manager' })
  const uploadInput = useRef<HTMLInputElement>(null)
  const [sidebarItems, setSidebarItems] = useState<SidebarItem[]>([])
  const [preferencesReady, setPreferencesReady] = useState(false)
  const saveQueue = useRef(Promise.resolve())
  const lastSavedPreferences = useRef<string | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [dropTarget, setDropTarget] = useState<{
    visible: boolean
    index: number
  } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerPath, setPickerPath] = useState('/')
  const [pickerEntries, setPickerEntries] = useState<FileEntry[]>([])
  const [pickerNextOffset, setPickerNextOffset] = useState<number | undefined>()
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerError, setPickerError] = useState('')
  const [pickerIcon, setPickerIcon] = useState<SidebarIcon>('folder')
  const [history, setHistory] = useState<ExplorerHistory>({
    items: [],
    index: -1,
  })
  const currentLocation = history.items[history.index]
  const directoryPath = currentLocation?.directoryPath ?? null
  const selectedPath = currentLocation?.selectedPath ?? null
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [nextOffset, setNextOffset] = useState<number | undefined>()
  const [query, setQuery] = useState('')
  const [settings, setSettings] = useState<FileSettings>(defaultSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clipboard, setClipboard] = useState<{
    path: string
    mode: 'copy' | 'move'
    icon?: string
  } | null>(null)
  const [menu, setMenu] = useState<{
    x: number
    y: number
    entry: FileEntry | null
  } | null>(null)
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [copy, setCopy] = useState<{
    directory: string
    name: string
    bytes: number
    total?: number
    source: string
    icon: string
    failed?: boolean
  } | null>(null)
  const [notice, setNotice] = useState('')
  const [copiedPath, setCopiedPath] = useState<string | null>(null)
  const copiedPathTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion((value) => value + 1)

  useEffect(
    () => () => {
      if (copiedPathTimeout.current) clearTimeout(copiedPathTimeout.current)
    },
    [],
  )

  useEffect(() => {
    if (!preferencesReady) return
    const next = { settings, sidebar: sidebarItems }
    const encoded = JSON.stringify(next)
    if (encoded === lastSavedPreferences.current) return
    const pending = setTimeout(() => {
      saveQueue.current = saveQueue.current
        .catch(() => undefined)
        .then(async () => {
          await saveFileManagerPreferences(next)
          lastSavedPreferences.current = encoded
        })
      void saveQueue.current.catch(() => {
        setError('Could not save File Manager setup to your profile.')
      })
    }, 400)
    return () => clearTimeout(pending)
  }, [settings, sidebarItems, preferencesReady])

  useEffect(() => {
    if (!pickerOpen) return
    let active = true
    setPickerLoading(true)
    setPickerError('')
    listFiles(pickerPath)
      .then((listing) => {
        if (!active) return
        setPickerEntries(
          listing.entries.filter((item) => item.kind === 'directory'),
        )
        setPickerNextOffset(listing.nextOffset)
        setPickerLoading(false)
      })
      .catch((failure) => {
        if (!active) return
        setPickerError(errorMessage(failure))
        setPickerLoading(false)
      })
    return () => {
      active = false
    }
  }, [pickerOpen, pickerPath])

  useEffect(() => {
    let active = true
    Promise.all([listLocations(), getFileManagerPreferences()])
      .then(([{ locations: loaded }, preferences]) => {
        if (!active) return
        lastSavedPreferences.current = preferences.configured
          ? JSON.stringify({
              settings: preferences.settings,
              sidebar: preferences.sidebar,
            })
          : null
        setSettings(preferences.settings)
        setSidebarItems(hydrateSidebarItems(preferences.sidebar, loaded))
        setPreferencesReady(true)
        const initialPath =
          loaded.find((item) => item.kind === 'downloads')?.path ??
          loaded.find((item) => item.kind === 'home')?.path ??
          '/'
        setHistory({
          items: [{ directoryPath: initialPath, selectedPath: null }],
          index: 0,
        })
      })
      .catch((failure) => {
        if (active) {
          setError(errorMessage(failure))
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (directoryPath === null) return
    let active = true
    setLoading(true)
    setError('')
    listFiles(directoryPath)
      .then((listing) => {
        if (!active) return
        setEntries(listing.entries)
        setNextOffset(listing.nextOffset)
        setLoading(false)
        setHistory((current) => {
          const location = current.items[current.index]
          if (
            location?.directoryPath !== listing.path ||
            !location.selectedPath ||
            listing.entries.some(
              (entry) => entry.path === location.selectedPath,
            )
          )
            return current
          const items = [...current.items]
          items[current.index] = { ...location, selectedPath: null }
          return { ...current, items }
        })
      })
      .catch((failure) => {
        if (active) {
          setError(errorMessage(failure))
          setEntries([])
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [directoryPath, version])

  const selected = entries.find((entry) => entry.path === selectedPath)
  const visibleEntries = entries
    .filter(
      (entry) =>
        (settings.showHidden || !entry.name.startsWith('.')) &&
        entry.name
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => {
      if (
        settings.foldersFirst &&
        a.kind === 'directory' &&
        b.kind !== 'directory'
      )
        return -1
      if (
        settings.foldersFirst &&
        a.kind !== 'directory' &&
        b.kind === 'directory'
      )
        return 1
      if (settings.sortOrder === 'modified-desc')
        return (
          new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime()
        )
      if (settings.sortOrder === 'modified-asc')
        return (
          new Date(a.modifiedAt).getTime() - new Date(b.modifiedAt).getTime()
        )
      if (settings.sortOrder === 'size-desc') return b.size - a.size
      const result = a.name.localeCompare(b.name, undefined, { numeric: true })
      return settings.sortOrder === 'name-desc' ? -result : result
    })
  const crumbs =
    directoryPath === null
      ? []
      : [
          { name: 'Root', path: '/' },
          ...directoryPath
            .split('/')
            .filter(Boolean)
            .map((name, index, parts) => ({
              name,
              path: `/${parts.slice(0, index + 1).join('/')}`,
            })),
        ]
  const visibleSidebarItems = sidebarItems.filter((item) => item.visible)
  const hiddenSidebarItems = sidebarItems.filter((item) => !item.visible)

  const placeSidebarItem = (
    folder: { path: string; name: string; icon?: SidebarIcon },
    visible: boolean,
    index: number,
  ) => {
    setSidebarItems((current) => {
      const existing = current.find((item) => item.path === folder.path)
      const item: SidebarItem = existing
        ? { ...existing, visible, icon: folder.icon ?? existing.icon }
        : {
            path: folder.path,
            name: folder.name,
            kind: 'custom',
            icon: folder.icon ?? 'folder',
            visible,
            addedAt: Date.now(),
          }
      const remaining = current.filter(
        (candidate) => candidate.path !== folder.path,
      )
      const shown = remaining.filter((candidate) => candidate.visible)
      const hidden = remaining.filter((candidate) => !candidate.visible)
      const target = visible ? shown : hidden
      const originalIndex = current
        .filter((candidate) => candidate.visible === visible)
        .findIndex((candidate) => candidate.path === folder.path)
      const insertionIndex =
        originalIndex >= 0 && originalIndex < index ? index - 1 : index
      target.splice(
        Math.max(0, Math.min(insertionIndex, target.length)),
        0,
        item,
      )
      return [...shown, ...hidden]
    })
  }
  const sortSidebar = (order: 'name' | 'recent') => {
    setSidebarItems((current) => {
      const shown = current.filter((item) => item.visible)
      shown.sort((a, b) =>
        order === 'name'
          ? a.name.localeCompare(b.name, undefined, { numeric: true })
          : b.addedAt - a.addedAt || a.name.localeCompare(b.name),
      )
      return [...shown, ...current.filter((item) => !item.visible)]
    })
  }
  const readDraggedFolder = (event: DragEvent<HTMLElement>) => {
    try {
      const value = JSON.parse(
        event.dataTransfer.getData('application/x-glass-folder'),
      ) as { path?: string; name?: string }
      if (
        typeof value.path === 'string' &&
        value.path.startsWith('/') &&
        typeof value.name === 'string'
      )
        return { path: value.path, name: value.name }
    } catch {
      // Ignore drags from outside this file explorer.
    }
    return null
  }
  const handleSidebarDrop = (
    event: DragEvent<HTMLElement>,
    visible: boolean,
    index: number,
  ) => {
    event.preventDefault()
    event.stopPropagation()
    const folder = readDraggedFolder(event)
    if (folder) placeSidebarItem(folder, visible, index)
    setDropTarget(null)
  }
  const openFolderPicker = () => {
    setPickerPath(directoryPath ?? '/')
    setPickerEntries([])
    setPickerIcon('folder')
    setPickerOpen(true)
  }
  const addPickedFolder = () => {
    const name = pickerPath.split('/').filter(Boolean).pop() ?? 'Root'
    placeSidebarItem(
      { path: pickerPath, name, icon: pickerIcon },
      true,
      visibleSidebarItems.length,
    )
    setPickerOpen(false)
    setLibraryOpen(true)
  }
  const loadMorePicker = async () => {
    if (pickerNextOffset === undefined) return
    setPickerLoading(true)
    try {
      const listing = await listFiles(pickerPath, pickerNextOffset)
      setPickerEntries((current) => [
        ...current,
        ...listing.entries.filter((item) => item.kind === 'directory'),
      ])
      setPickerNextOffset(listing.nextOffset)
    } catch (failure) {
      setPickerError(errorMessage(failure))
    } finally {
      setPickerLoading(false)
    }
  }

  const visit = (filePath: string, fileSelection: string | null = null) => {
    if (directoryPath === filePath && selectedPath === fileSelection) return
    setHistory((current) => {
      const items = [
        ...current.items.slice(0, current.index + 1),
        { directoryPath: filePath, selectedPath: fileSelection },
      ].slice(-100)
      return { items, index: items.length - 1 }
    })
    if (directoryPath !== filePath) setQuery('')
    setNotice('')
    setMenu(null)
  }
  const goTo = (filePath: string) => visit(filePath)
  const selectPath = (filePath: string | null) => {
    if (directoryPath) visit(directoryPath, filePath)
  }
  const moveHistory = (offset: -1 | 1) => {
    setHistory((current) => ({
      ...current,
      index: Math.max(
        0,
        Math.min(current.items.length - 1, current.index + offset),
      ),
    }))
    setQuery('')
    setNotice('')
    setMenu(null)
  }
  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action()
      setNotice(success)
      setError('')
      refresh()
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }
  const openEntry = (entry: FileEntry) => {
    if (entry.kind === 'directory') goTo(entry.path)
    else selectPath(entry.path)
  }
  const openMenu = (
    event: MouseEvent<HTMLElement>,
    entry: FileEntry | null,
  ) => {
    event.preventDefault()
    event.stopPropagation()
    if (entry) selectPath(entry.path)
    setMenu({ x: event.clientX, y: event.clientY, entry })
  }
  const startCopy = async (source: string, directory: string, name: string, icon: string) => {
    if (copy && !copy.failed) return
    setCopy({ source, directory, name, icon, bytes: 0 })
    setError('')
    try {
      await copyWithProgress(source, joinPath(directory, name), (bytes, total) => {
        setCopy({ source, directory, name, icon, bytes, total })
      })
      setCopy(null)
      setNotice(`Copied ${name}`)
      refresh()
    } catch (failure) {
      setCopy({ source, directory, name, icon, bytes: 0, failed: true })
      setError(errorMessage(failure))
    }
  }
  const paste = async () => {
    if (!clipboard || !directoryPath) return
    const name = clipboard.path.split('/').pop()!
    if (clipboard.mode === 'copy') return startCopy(clipboard.path, directoryPath, name, clipboard.icon ?? `${iconBase}folder.png`)
    await run(
      () =>
        transferFile(
          clipboard.path,
          joinPath(directoryPath, name),
          clipboard.mode,
        ),
      `Moved ${name}`,
    )
    if (clipboard.mode === 'move') setClipboard(null)
  }
  const copyFraction = copy?.total ? Math.min(0.99, copy.bytes / copy.total) : undefined
  const createNewFolder = async () => {
    if (!directoryPath) return
    let name = 'New folder',
      suffix = 2
    while (entries.some((entry) => entry.name === name))
      name = `New folder ${suffix++}`
    try {
      await createFolder(joinPath(directoryPath, name))
      setNotice(`Created ${name}`)
      refresh()
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }
  const finishRename = async () => {
    if (!renamingPath) return
    const source = renamingPath,
      name = draftName.trim()
    setRenamingPath(null)
    if (!name || name === source.split('/').pop()) return
    await run(() => renameFile(source, name), `Renamed to ${name}`)
  }
  const remove = (entry: FileEntry) => {
    if (
      !window.confirm(
        `Delete ${entry.name}${entry.kind === 'directory' ? ' and everything inside it' : ''}?`,
      )
    )
      return
    void run(() => deleteFile(entry.path), `Deleted ${entry.name}`)
  }
  const copyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path)
      if (copiedPathTimeout.current) clearTimeout(copiedPathTimeout.current)
      setCopiedPath(path)
      copiedPathTimeout.current = setTimeout(() => setCopiedPath(null), 2000)
      setError('')
    } catch {
      setError('Could not copy the path.')
    }
  }
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!directoryPath || !event.target.files?.length) return
    for (const file of Array.from(event.target.files))
      await run(
        () => uploadFile(joinPath(directoryPath, file.name), file),
        `Uploaded ${file.name}`,
      )
    event.target.value = ''
  }
  const loadMore = async () => {
    if (!directoryPath || nextOffset === undefined) return
    setLoadingMore(true)
    try {
      const listing = await listFiles(directoryPath, nextOffset)
      setEntries((current) => [...current, ...listing.entries])
      setNextOffset(listing.nextOffset)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setLoadingMore(false)
    }
  }
  const menuEntry = menu?.entry
  const menuItems: ContextMenuItem[] = menuEntry
    ? [
        {
          id: 'open',
          label: 'Open',
          icon: Folder,
          onSelect: () => openEntry(menuEntry),
        },
        {
          id: 'download',
          label: 'Download',
          icon: Download,
          disabled: menuEntry.kind !== 'file',
          onSelect: () => {
            window.location.href = fileContentURL(menuEntry.path, true)
          },
        },
        {
          id: 'copy',
          label: 'Copy',
          icon: Copy,
          onSelect: () => setClipboard({ path: menuEntry.path, mode: 'copy', icon: fileIcon(menuEntry) }),
        },
        {
          id: 'cut',
          label: 'Cut',
          icon: Scissors,
          onSelect: () => setClipboard({ path: menuEntry.path, mode: 'move' }),
        },
        {
          id: 'rename',
          label: 'Rename',
          icon: Pencil,
          onSelect: () => {
            setRenamingPath(menuEntry.path)
            setDraftName(menuEntry.name)
          },
        },
        {
          id: 'copy-path',
          label: 'Copy path',
          icon: File,
          onSelect: () => void copyPath(menuEntry.path),
        },
        {
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          destructive: true,
          onSelect: () => remove(menuEntry),
        },
      ]
    : [
        {
          id: 'paste',
          label: 'Paste',
          icon: ClipboardPaste,
          disabled: !clipboard,
          onSelect: () => void paste(),
        },
        {
          id: 'new-folder',
          label: 'New folder',
          icon: Plus,
          onSelect: () => void createNewFolder(),
        },
        {
          id: 'upload',
          label: 'Upload files',
          icon: Upload,
          onSelect: () => uploadInput.current?.click(),
        },
        {
          id: 'settings',
          label: 'Explorer settings',
          icon: FolderCog,
          onSelect: () => setSettingsOpen(true),
        },
      ]

  const renderSidebarItem = (
    item: SidebarItem,
    index: number,
    visible: boolean,
    count: number,
  ) => {
    const Icon =
      sidebarIconOptions.find((option) => option.id === item.icon)?.Icon ??
      Folder
    const dropBefore =
      dropTarget?.visible === visible && dropTarget.index === index
    const dropAfter =
      dropTarget?.visible === visible &&
      dropTarget.index === index + 1 &&
      index === count - 1
    return (
      <div
        key={item.path}
        draggable={libraryOpen}
        onDragStart={(event) => {
          event.dataTransfer.setData(
            'application/x-glass-folder',
            JSON.stringify({ path: item.path, name: item.name }),
          )
          event.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => setDropTarget(null)}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('application/x-glass-folder'))
            return
          event.preventDefault()
          event.stopPropagation()
          const bounds = event.currentTarget.getBoundingClientRect()
          setDropTarget({
            visible,
            index:
              index + (event.clientY > bounds.top + bounds.height / 2 ? 1 : 0),
          })
        }}
        onDrop={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect()
          handleSidebarDrop(
            event,
            visible,
            index + (event.clientY > bounds.top + bounds.height / 2 ? 1 : 0),
          )
        }}
        className={cn(
          'relative flex items-center rounded-lg transition-colors hover:bg-black/10 dark:hover:bg-white/10',
          dropBefore && 'border-t-2 border-cyan-400',
          dropAfter && 'border-b-2 border-cyan-400',
          !visible && 'opacity-55',
          directoryPath === item.path && 'bg-black/10 dark:bg-white/15',
        )}
      >
        <button
          type="button"
          aria-label={item.name}
          aria-current={directoryPath === item.path ? 'page' : undefined}
          title={item.name}
          onClick={() => goTo(item.path)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm font-medium max-md:justify-center max-md:px-1"
        >
          <Icon className="size-5 shrink-0 stroke-[1.8]" />
          <span className="truncate max-md:hidden">{item.name}</span>
        </button>
        {libraryOpen && (
          <span className="flex shrink-0 items-center pr-2 max-md:hidden">
            <GripVertical
              aria-label={`Drag ${item.name} to reorder`}
              className="size-4 cursor-grab opacity-50"
            />
          </span>
        )}
      </div>
    )
  }

  return (
    <Window
      title="File Manager"
      icon={Folder}
      canMaximize
      onClose={() => {
        if (confirmClose()) navigate('/')
      }}
      className="h-full"
      contentClassName="flex flex-col gap-5 pt-8"
    >
      <input
        ref={uploadInput}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => void upload(event)}
        aria-label="Upload files"
      />
      <div className="flex h-12 shrink-0 items-center gap-3 rounded-2xl border border-black/5 bg-black/5 px-4 focus-within:ring-2 focus-within:ring-cyan-300/60 dark:border-white/5 dark:bg-black/30">
        <Search aria-hidden="true" className="size-4 shrink-0 opacity-55" />
        <input
          aria-label="Search files"
          placeholder="Search files..."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#151A21]/45 dark:placeholder:text-white/45"
        />
        {query && (
          <ButtonTooltip label="Clear search" side="bottom">
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <X className="size-4" />
            </button>
          </ButtonTooltip>
        )}
        <ButtonTooltip label="Refresh files" side="bottom">
          <button
            type="button"
            aria-label="Refresh files"
            onClick={refresh}
            className="rounded-md p-1 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <RefreshCw className="size-4" />
          </button>
        </ButtonTooltip>
        <ButtonTooltip label="File options" side="bottom">
          <button
            type="button"
            aria-label="File options"
            onClick={(event) => openMenu(event, null)}
            className="rounded-md p-1 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <ListFilter className="size-5" />
          </button>
        </ButtonTooltip>
      </div>
      <div className="flex min-h-0 flex-1 gap-5">
        <aside
          aria-label="File locations"
          className="relative flex w-64 shrink-0 flex-col rounded-2xl border border-black/5 bg-black/5 p-3 dark:border-white/5 dark:bg-black/30 max-md:w-12 max-md:p-1.5"
        >
          <div className="min-h-0 flex-1 overflow-y-auto">
            {libraryOpen && (
              <div className="mb-3 px-1 max-md:hidden">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold">Library</span>
                  <button
                    type="button"
                    onClick={() => setLibraryOpen(false)}
                    className="text-xs opacity-70 hover:opacity-100"
                  >
                    Done
                  </button>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => sortSidebar('name')}
                    className="rounded-md bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
                  >
                    A–Z
                  </button>
                  <button
                    type="button"
                    onClick={() => sortSidebar('recent')}
                    className="rounded-md bg-white/5 px-2 py-1 text-[11px] hover:bg-white/10"
                  >
                    Recently added
                  </button>
                </div>
              </div>
            )}
            <nav
              aria-label="Visible folders"
              className="min-h-8 space-y-1"
              onDragOver={(event) => {
                if (
                  !event.dataTransfer.types.includes(
                    'application/x-glass-folder',
                  )
                )
                  return
                event.preventDefault()
                setDropTarget({
                  visible: true,
                  index: visibleSidebarItems.length,
                })
              }}
              onDrop={(event) =>
                handleSidebarDrop(event, true, visibleSidebarItems.length)
              }
            >
              {visibleSidebarItems.map((item, index) =>
                renderSidebarItem(
                  item,
                  index,
                  true,
                  visibleSidebarItems.length,
                ),
              )}
              {!visibleSidebarItems.length && (
                <p className="rounded-lg border border-dashed border-white/20 p-2 text-xs opacity-60 max-md:hidden">
                  Drop a folder here.
                </p>
              )}
            </nav>
            {libraryOpen && (
              <div className="mt-2 max-md:hidden">
                <button
                  type="button"
                  onClick={openFolderPicker}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-white/20 py-2 text-xs font-medium hover:bg-white/10"
                >
                  <Plus className="size-4" /> Add folder
                </button>
                <div className="my-3 border-t border-white/10" />
                <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide opacity-50">
                  Hidden folders
                </p>
                <div
                  role="group"
                  aria-label="Hidden folders"
                  className="min-h-24 space-y-1 rounded-lg border border-dashed border-white/15 p-1"
                  onDragOver={(event) => {
                    if (
                      !event.dataTransfer.types.includes(
                        'application/x-glass-folder',
                      )
                    )
                      return
                    event.preventDefault()
                    setDropTarget({
                      visible: false,
                      index: hiddenSidebarItems.length,
                    })
                  }}
                  onDrop={(event) =>
                    handleSidebarDrop(event, false, hiddenSidebarItems.length)
                  }
                >
                  {hiddenSidebarItems.map((item, index) =>
                    renderSidebarItem(
                      item,
                      index,
                      false,
                      hiddenSidebarItems.length,
                    ),
                  )}
                  <div
                    className={cn(
                      'flex min-h-12 items-center justify-center rounded-md px-2 py-2 text-center text-xs opacity-50',
                      dropTarget?.visible === false &&
                        dropTarget.index === hiddenSidebarItems.length &&
                        'bg-cyan-400/15 text-cyan-300 opacity-100',
                    )}
                    onDragOver={(event) => {
                      if (
                        !event.dataTransfer.types.includes(
                          'application/x-glass-folder',
                        )
                      )
                        return
                      event.preventDefault()
                      event.stopPropagation()
                      setDropTarget({
                        visible: false,
                        index: hiddenSidebarItems.length,
                      })
                    }}
                    onDrop={(event) =>
                      handleSidebarDrop(event, false, hiddenSidebarItems.length)
                    }
                  >
                    Drag folders here to hide them.
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="mt-auto flex gap-1">
            <ButtonTooltip label="Explorer settings">
              <button
                type="button"
                aria-label="Explorer settings"
                onClick={() => setSettingsOpen((value) => !value)}
                className="rounded-lg p-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <FolderCog className="size-5" />
              </button>
            </ButtonTooltip>
            <ButtonTooltip
              label={libraryOpen ? 'Close library editor' : 'Edit library'}
            >
              <button
                type="button"
                aria-label={
                  libraryOpen ? 'Close library editor' : 'Edit library'
                }
                onClick={() => setLibraryOpen((value) => !value)}
                className={cn(
                  'rounded-lg p-2 hover:bg-black/10 dark:hover:bg-white/10',
                  libraryOpen && 'bg-black/10 dark:bg-white/10',
                )}
              >
                <Library className="size-5" />
              </button>
            </ButtonTooltip>
            <ButtonTooltip label="New folder">
              <button
                type="button"
                aria-label="New folder"
                onClick={() => void createNewFolder()}
                className="rounded-lg p-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <FolderPlus className="size-5" />
              </button>
            </ButtonTooltip>
            <ButtonTooltip label="Upload files">
              <button
                type="button"
                aria-label="Choose files to upload"
                onClick={() => uploadInput.current?.click()}
                className="rounded-lg p-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <Upload className="size-5" />
              </button>
            </ButtonTooltip>
          </div>
          {settingsOpen && (
            <div
              role="dialog"
              aria-label="Explorer settings"
              className="absolute bottom-14 left-2 z-20 w-72 rounded-xl border border-black/10 bg-[#EAF0F7] p-4 text-[#151A21] shadow-2xl dark:border-white/10 dark:bg-[#222932] dark:text-white max-md:left-10"
            >
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Explorer settings</h3>
                <ButtonTooltip label="Close settings">
                  <button
                    type="button"
                    aria-label="Close settings"
                    onClick={() => setSettingsOpen(false)}
                  >
                    <X className="size-4" />
                  </button>
                </ButtonTooltip>
              </div>
              <label className="mb-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.showHidden}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      showHidden: event.target.checked,
                    }))
                  }
                />
                Show hidden files and folders
              </label>
              <label className="mb-4 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={settings.foldersFirst}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      foldersFirst: event.target.checked,
                    }))
                  }
                />
                Folders first
              </label>
              <label className="block text-sm">
                <span className="mb-1 block opacity-65">
                  Default sort order
                </span>
                <select
                  value={settings.sortOrder}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      sortOrder: event.target
                        .value as FileSettings['sortOrder'],
                    }))
                  }
                  className="w-full rounded-lg border border-black/15 bg-white/70 px-2 py-2 text-[#151A21] dark:border-white/15 dark:bg-[#151A21] dark:text-white"
                >
                  <option value="name-asc">Name A to Z</option>
                  <option value="name-desc">Name Z to A</option>
                  <option value="modified-desc">Modified newest</option>
                  <option value="modified-asc">Modified oldest</option>
                  <option value="size-desc">Size largest</option>
                </select>
              </label>
            </div>
          )}
        </aside>
        <div
          className="relative flex min-w-0 flex-1 flex-col"
          onContextMenu={(event) => openMenu(event, null)}
        >
          <nav
            aria-label="Breadcrumb"
            className="flex min-h-8 items-center justify-between gap-3 text-sm font-medium"
          >
            <span className="flex min-w-0 items-center gap-1 overflow-x-auto">
              {crumbs.map((crumb, index) => (
                <span
                  key={crumb.path}
                  className="flex shrink-0 items-center gap-1"
                >
                  <button
                    type="button"
                    title={crumb.name}
                    onClick={() => goTo(crumb.path)}
                    aria-current={
                      index === crumbs.length - 1 ? 'page' : undefined
                    }
                    className="rounded-md px-1 py-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    {crumb.name}
                  </button>
                  {index < crumbs.length - 1 && (
                    <span aria-hidden="true" className="opacity-50">
                      ›
                    </span>
                  )}
                </span>
              ))}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <ButtonTooltip label="Go back" side="bottom">
                <button
                  type="button"
                  aria-label="Go back"
                  disabled={history.index <= 0}
                  onClick={() => moveHistory(-1)}
                  className="rounded-md p-1.5 hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-white/10"
                >
                  <ChevronLeft className="size-4" />
                </button>
              </ButtonTooltip>
              <ButtonTooltip label="Go forward" side="bottom">
                <button
                  type="button"
                  aria-label="Go forward"
                  disabled={history.index >= history.items.length - 1}
                  onClick={() => moveHistory(1)}
                  className="rounded-md p-1.5 hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-white/10"
                >
                  <ChevronRight className="size-4" />
                </button>
              </ButtonTooltip>
            </span>
          </nav>
          {error && (
            <div
              role="alert"
              className="my-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300"
            >
              {error}
            </div>
          )}
          <div className="flex min-h-0 flex-1 gap-4 pt-5">
            <div
              className="min-w-0 flex-1 overflow-y-auto"
              onClick={() => selectPath(null)}
            >
              {copy && (
                <div role="status" className="mb-3 rounded-lg bg-black/10 p-2 text-sm dark:bg-white/10">
                  {copy.failed ? (
                    <button type="button" onClick={() => void startCopy(copy.source, copy.directory, copy.name, copy.icon)}>
                      Retry copying {copy.name}
                    </button>
                  ) : (
                    <>
                      Copying {copy.name} · {formatSize(copy.bytes)} copied
                      <progress value={copyFraction} aria-label="Overall copy progress" className="block w-full" />
                    </>
                  )}
                </div>
              )}
              {loading ? (
                <p className="p-6 text-sm opacity-60">Loading files...</p>
              ) : visibleEntries.length || (copy?.directory === directoryPath && !copy.failed) ? (
                <div
                  role="list"
                  aria-label="Files"
                  className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] content-start gap-x-3 gap-y-5 pb-5"
                >
                  {copy && copy.directory === directoryPath && !copy.failed && (
                    <div role="listitem" className="flex min-w-0 flex-col items-center gap-1 p-2">
                      <img src={copy.icon} alt="" width="80" height="80" className="opacity-40" />
                      <span className="w-full truncate text-center text-sm">{copy.name}</span>
                      <progress value={copyFraction} aria-label={`Copying ${copy.name}`} className="w-full max-w-24" />
                    </div>
                  )}
                  {visibleEntries.map((entry) => (
                    <div
                      key={entry.path}
                      role="listitem"
                      draggable={entry.kind === 'directory'}
                      onDragStart={(event) => {
                        if (entry.kind !== 'directory') return
                        event.dataTransfer.setData(
                          'application/x-glass-folder',
                          JSON.stringify({
                            path: entry.path,
                            name: entry.name,
                          }),
                        )
                        event.dataTransfer.effectAllowed = 'copy'
                      }}
                      onDragEnd={() => setDropTarget(null)}
                      onContextMenu={(event) => openMenu(event, entry)}
                      className={cn(
                        'flex min-w-0 flex-col items-center rounded-xl px-2 py-2 transition-colors hover:bg-black/5 dark:hover:bg-white/5',
                        selectedPath === entry.path &&
                          'bg-black/10 dark:bg-white/10',
                        clipboard?.path === entry.path &&
                          clipboard.mode === 'move' &&
                          'opacity-50',
                      )}
                      onClick={(event) => {
                        event.stopPropagation()
                        selectPath(entry.path)
                      }}
                      onDoubleClick={() => openEntry(entry)}
                    >
                      <img
                        src={fileIcon(entry)}
                        alt=""
                        width="80"
                        height="80"
                        className="size-20 object-contain"
                        draggable={false}
                      />
                      {renamingPath === entry.path ? (
                        <input
                          autoFocus
                          aria-label={`Rename ${entry.name}`}
                          value={draftName}
                          onChange={(event) => setDraftName(event.target.value)}
                          onBlur={() => void finishRename()}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') void finishRename()
                            if (event.key === 'Escape') setRenamingPath(null)
                          }}
                          onClick={(event) => event.stopPropagation()}
                          className="mt-1 w-full rounded bg-white px-1 text-center text-sm text-[#151A21] outline-2 outline-cyan-400 dark:bg-[#2a303a] dark:text-white"
                        />
                      ) : (
                        <button
                          type="button"
                          title={entry.name}
                          onClick={(event) => {
                            event.stopPropagation()
                            selectPath(entry.path)
                          }}
                          onDoubleClick={(event) => {
                            event.stopPropagation()
                            openEntry(entry)
                          }}
                          className="mt-1 w-full truncate text-center text-sm font-medium"
                        >
                          {entry.name}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="px-4 py-12 text-center text-sm opacity-55">
                  {query
                    ? 'No files match your search.'
                    : 'This folder is empty.'}
                </p>
              )}
              {nextOffset !== undefined && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMore()}
                  className="mx-auto mb-4 block rounded-lg px-3 py-2 text-sm hover:bg-black/10 dark:hover:bg-white/10"
                >
                  {loadingMore ? 'Loading...' : 'Load more files'}
                </button>
              )}
            </div>
            {selected && (
              <DetailsPanel
                key={selected.path}
                entry={selected}
                onClose={() => selectPath(null)}
                onCopy={() => {
                  setClipboard({ path: selected.path, mode: 'copy', icon: fileIcon(selected) })
                  setNotice(`Copied ${selected.name} to clipboard`)
                }}
                onCopyPath={(path) => void copyPath(path)}
                pathCopied={copiedPath === selected.path}
                onDelete={() => remove(selected)}
              />
            )}
          </div>
          <div
            aria-live="polite"
            className="flex min-h-7 shrink-0 items-center justify-between gap-3 pt-1 text-xs"
          >
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate opacity-60">
                {selected?.path || directoryPath || 'Connecting to server...'}
              </span>
              {(selected?.path || directoryPath) && (
                <PathCopyButton
                  path={(selected?.path || directoryPath)!}
                  copied={copiedPath === (selected?.path || directoryPath)}
                  onCopy={(path) => void copyPath(path)}
                />
              )}
            </span>
            {notice && <span className="shrink-0 opacity-60">{notice}</span>}
          </div>
        </div>
      </div>
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setPickerOpen(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add folder to library"
            className="flex max-h-[min(720px,90vh)] w-full max-w-lg flex-col rounded-2xl border border-white/10 bg-[#222932] p-5 text-white shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">Add folder to library</h3>
              <ButtonTooltip label="Close folder picker">
                <button
                  type="button"
                  aria-label="Close folder picker"
                  onClick={() => setPickerOpen(false)}
                  className="rounded-md p-1 hover:bg-white/10"
                >
                  <X className="size-4" />
                </button>
              </ButtonTooltip>
            </div>
            <p className="mb-2 text-xs opacity-60">
              Browse to the folder you want to add.
            </p>
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-black/25 px-3 py-2 text-sm">
              <button
                type="button"
                aria-label="Go to parent folder"
                title="Go to parent folder"
                disabled={pickerPath === '/'}
                onClick={() =>
                  setPickerPath(
                    pickerPath.split('/').slice(0, -1).join('/') || '/',
                  )
                }
                className="rounded p-1 hover:bg-white/10 disabled:opacity-35"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-0 truncate" title={pickerPath}>
                {pickerPath}
              </span>
            </div>
            <div className="min-h-28 flex-1 overflow-y-auto rounded-lg border border-white/10 p-1">
              {pickerLoading && !pickerEntries.length ? (
                <p className="flex items-center gap-2 p-3 text-sm opacity-60">
                  <LoaderCircle className="size-4 animate-spin" /> Loading
                  folders...
                </p>
              ) : pickerError ? (
                <p role="alert" className="p-3 text-sm text-rose-300">
                  {pickerError}
                </p>
              ) : pickerEntries.filter(
                  (item) => settings.showHidden || !item.name.startsWith('.'),
                ).length ? (
                pickerEntries
                  .filter(
                    (item) => settings.showHidden || !item.name.startsWith('.'),
                  )
                  .map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        setPickerEntries([])
                        setPickerPath(item.path)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10"
                    >
                      <Folder className="size-4 shrink-0" />
                      <span className="truncate">{item.name}</span>
                      <ChevronRight className="ml-auto size-4 shrink-0 opacity-45" />
                    </button>
                  ))
              ) : (
                <p className="p-3 text-sm opacity-55">No subfolders here.</p>
              )}
              {pickerNextOffset !== undefined && (
                <button
                  type="button"
                  disabled={pickerLoading}
                  onClick={() => void loadMorePicker()}
                  className="w-full rounded-lg px-3 py-2 text-xs hover:bg-white/10"
                >
                  Load more folders
                </button>
              )}
            </div>
            <p className="mb-2 mt-4 text-xs font-medium">Choose an icon</p>
            <div className="grid grid-cols-5 gap-2">
              {sidebarIconOptions.map(({ id, label, Icon }) => (
                <ButtonTooltip key={id} label={label}>
                  <button
                    type="button"
                    aria-label={`Use ${label} icon`}
                    aria-pressed={pickerIcon === id}
                    onClick={() => setPickerIcon(id)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-lg border border-white/10 hover:bg-white/10',
                      pickerIcon === id &&
                        'border-cyan-400 bg-cyan-400/15 text-cyan-300',
                    )}
                  >
                    <Icon className="size-5" />
                  </button>
                </ButtonTooltip>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="rounded-lg px-3 py-2 text-sm hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(pickerError)}
                onClick={addPickedFolder}
                className="rounded-lg bg-cyan-500 px-3 py-2 text-sm font-semibold text-[#151A21] hover:bg-cyan-400 disabled:opacity-40"
              >
                Add this folder
              </button>
            </div>
          </div>
        </div>
      )}
      <ContextMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={menuItems}
        onClose={() => setMenu(null)}
      />
    </Window>
  )
}
