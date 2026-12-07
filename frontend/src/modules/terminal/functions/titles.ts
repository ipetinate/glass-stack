import type { TerminalMeta } from '../api/terminal'

const SHELL_COMMANDS = new Set([
  'zsh',
  'bash',
  'sh',
  'fish',
  'ash',
  'dash',
  'ksh',
  'tcsh',
  'csh',
  'tmux',
])

export function isShellCommand(command: string): boolean {
  if (!command) return true
  const base = command.split('/').filter(Boolean).pop() ?? ''
  return SHELL_COMMANDS.has(base.toLowerCase())
}

export function displayPath(path: string, home = ''): string {
  if (!path) return '~'
  if (home && path === home) return '~'
  if (home && path.startsWith(`${home}/`)) {
    return `~${path.slice(home.length)}`
  }
  const trimmed = path.replace(/\/+$/, '')
  const base = trimmed.split('/').filter(Boolean).pop() ?? trimmed
  return base || '~'
}

export type AutoTitleResult = {
  title: string
  sticky: string | undefined
}

export function autoTitle(
  info: TerminalMeta,
  stickyCommand?: string,
): AutoTitleResult {
  const command = info.command.trim()
  if (isShellCommand(command)) {
    if (stickyCommand) {
      return { title: stickyCommand, sticky: stickyCommand }
    }
    return { title: displayPath(info.path, info.home), sticky: undefined }
  }
  const title = command || displayPath(info.path, info.home)
  return { title, sticky: command }
}