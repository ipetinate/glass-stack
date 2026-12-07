import { glassAPIURL, glassRequest, readCookie } from '@/lib/glass-api'

export const TERMINAL_SUBPROTOCOL = 'glass-stack-terminal.v1'

export type TerminalSessionStatus = 'running' | 'exited'

export type TerminalSession = {
  id: string
  title: string
  cwd?: string
  shell?: string
  cols: number
  rows: number
  status: TerminalSessionStatus
  exitCode?: number
  exitMessage?: string
  icon?: string
  background?: string
  titleLocked?: boolean
  createdAt: string
  updatedAt: string
}

export type TerminalMeta = {
  command: string
  path: string
  home?: string
}

export type TerminalSessionUpdate = {
  title?: string
  icon?: string
  background?: string
  titleLocked?: boolean
  clear?: boolean
}

export type TerminalCapabilities = {
  shell?: string
  scrollbackLines: number
  maxSessionsPerUser: number
}

export type TerminalExitInfo = {
  code: number
  message: string
  reason: string
}

export const getTerminalCapabilities = () =>
  glassRequest<TerminalCapabilities>('/api/v1/terminal/capabilities')

export const createTerminalSession = (input?: { cwd?: string; shell?: string }) =>
  glassRequest<TerminalSession>('/api/v1/terminal/sessions', {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  })

export const getTerminalSessions = () =>
  glassRequest<{ sessions: TerminalSession[] }>('/api/v1/terminal/sessions')

export const getTerminalSession = (id: string) =>
  glassRequest<TerminalSession>(
    `/api/v1/terminal/sessions/${encodeURIComponent(id)}`,
  )

export const killTerminalSession = (id: string) =>
  glassRequest<void>(`/api/v1/terminal/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })

export const updateTerminalSession = (
  id: string,
  input: TerminalSessionUpdate,
) =>
  glassRequest<TerminalSession>(
    `/api/v1/terminal/sessions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(input) },
  )

export function terminalWebSocket(id: string): WebSocket {
  const url = glassAPIURL(
    `/api/v1/terminal/sessions/${encodeURIComponent(id)}/attach`,
  )
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const csrf = readCookie('glass_csrf')
  if (csrf) {
    url.searchParams.set('csrf', decodeURIComponent(csrf))
  }
  return new WebSocket(url.href, TERMINAL_SUBPROTOCOL)
}