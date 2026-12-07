import { glassAPIURL, glassRequest, readCookie } from '@/lib/glass-api'

export type FileEntry = {
  name: string
  path: string
  kind: 'directory' | 'file' | 'symlink' | 'other'
  size: number
  modifiedAt: string
  mode: string
  mimeType?: string
}

export type FileLocation = { name: string; path: string; kind: string }
export type FileListing = {
  path: string
  entries: FileEntry[]
  nextOffset?: number
}
export type DirectorySize = {
  bytes: number
  files: number
  folders: number
  partial: boolean
}
export type FileManagerPreferences = {
  configured: boolean
  settings: {
    showHidden: boolean
    foldersFirst: boolean
    sortOrder:
      'name-asc' | 'name-desc' | 'modified-desc' | 'modified-asc' | 'size-desc'
  }
  sidebar: {
    name: string
    path: string
    kind: string
    icon: string
    visible: boolean
    addedAt: number
  }[]
}

export const getFileManagerPreferences = () =>
  glassRequest<FileManagerPreferences>('/api/v1/files/preferences')

export const saveFileManagerPreferences = (
  preferences: Omit<FileManagerPreferences, 'configured'>,
) =>
  glassRequest<void>('/api/v1/files/preferences', {
    method: 'PUT',
    body: JSON.stringify(preferences),
  })

const pathQuery = (filePath: string) =>
  new URLSearchParams({ path: filePath }).toString()

export const listLocations = () =>
  glassRequest<{ locations: FileLocation[] }>('/api/v1/files/locations')

export const listFiles = (filePath: string, offset = 0) =>
  glassRequest<FileListing>(
    `/api/v1/files?${new URLSearchParams({ path: filePath, offset: String(offset) })}`,
  )

export const getDirectorySize = (filePath: string) =>
  glassRequest<DirectorySize>(`/api/v1/files/size?${pathQuery(filePath)}`)

export const fileContentURL = (filePath: string, download = false) =>
  glassAPIURL(
    `/api/v1/files/content?${pathQuery(filePath)}${download ? '&download=1' : ''}`,
  ).href

export const createFolder = (filePath: string) =>
  glassRequest<void>('/api/v1/files/folders', {
    method: 'POST',
    body: JSON.stringify({ path: filePath }),
  })

export const renameFile = (filePath: string, name: string) =>
  glassRequest<void>('/api/v1/files/rename', {
    method: 'PATCH',
    body: JSON.stringify({ path: filePath, name }),
  })

export const transferFile = (
  source: string,
  destination: string,
  mode: 'copy' | 'move',
) =>
  glassRequest<void>('/api/v1/files/transfer', {
    method: 'POST',
    body: JSON.stringify({ source, destination, mode }),
  })

export const deleteFile = (filePath: string) =>
  glassRequest<void>(`/api/v1/files?${pathQuery(filePath)}`, {
    method: 'DELETE',
  })

export async function readTextPreview(
  filePath: string,
  maxBytes = 262144,
): Promise<string> {
  const headers = new Headers({ Range: `bytes=0-${maxBytes - 1}` })
  const response = await fetch(fileContentURL(filePath), {
    credentials: 'include',
    headers,
  })
  if (!response.ok) throw new Error(`Preview failed: ${response.status}`)
  const buffer = await response.arrayBuffer()
  return new TextDecoder().decode(buffer.slice(0, maxBytes))
}

export async function uploadFile(filePath: string, file: File): Promise<void> {
  const headers = new Headers()
  const csrf = readCookie('glass_csrf')
  if (csrf) headers.set('X-CSRF-Token', decodeURIComponent(csrf))
  const url = glassAPIURL(`/api/v1/files/upload?${pathQuery(filePath)}`)
  const response = await fetch(url, {
    method: 'POST',
    body: file,
    credentials: 'include',
    headers,
  })
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as {
      message?: string
    }
    throw new Error(data.message ?? `Upload failed: ${response.status}`)
  }
}


export async function copyWithProgress(
  source: string,
  destination: string,
  onProgress: (bytes: number, total: number) => void,
) {
  const csrf = readCookie('glass_csrf')
  const response = await fetch(glassAPIURL('/api/v1/files/transfer'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/x-ndjson',
      'Content-Type': 'application/json',
      ...(csrf ? { 'X-CSRF-Token': decodeURIComponent(csrf) } : {}),
    },
    body: JSON.stringify({ source, destination, mode: 'copy' }),
  })
  if (!response.ok || !response.body) {
    const error = await response.json().catch(() => null)
    throw new Error(error?.message ?? 'Could not start the copy.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('The connection closed before the copy was confirmed.')
      pending += value
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (!line) continue
        const update = JSON.parse(line) as { done?: boolean; bytes?: number; total?: number; error?: string }
        if (update.error) throw new Error(update.error)
        if (update.done) return
        if (typeof update.bytes === 'number') onProgress(update.bytes, update.total ?? 0)
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
