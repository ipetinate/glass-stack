import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createTerminalSession,
  getTerminalSessions,
  killTerminalSession,
  updateTerminalSession,
  type TerminalSession,
} from '../api/terminal'
import { resetTerminalPatchState, useTerminalStore } from './terminal.store'

vi.mock('@/modules/terminal/api/terminal', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/terminal/api/terminal')
  >()
  return {
    ...actual,
    getTerminalSessions: vi.fn(),
    createTerminalSession: vi.fn(),
    killTerminalSession: vi.fn().mockResolvedValue(undefined),
    updateTerminalSession: vi.fn(),
  }
})

function makeSession(id: string, title: string): TerminalSession {
  return {
    id,
    title,
    cwd: '~',
    shell: '/bin/zsh',
    cols: 80,
    rows: 24,
    status: 'running',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

const SESSIONS = [makeSession('a', 'Sessão 1'), makeSession('b', 'Sessão 2')]

beforeEach(() => {
  vi.mocked(getTerminalSessions).mockResolvedValue({ sessions: [] })
  useTerminalStore.setState({
    sessions: SESSIONS,
    hydrated: true,
    hydrating: false,
    error: undefined,
    meta: {},
    stickyCommands: {},
  })
})

afterEach(() => {
  resetTerminalPatchState()
  vi.useRealTimers()
})

describe('terminal.store', () => {
  it('appends a new session at the end of the list', async () => {
    const created = makeSession('c', 'Sessão 3')
    vi.mocked(createTerminalSession).mockResolvedValue(created)

    const result = await useTerminalStore.getState().create()

    expect(result.id).toBe('c')
    expect(useTerminalStore.getState().sessions.map((s) => s.id)).toEqual([
      'a',
      'b',
      'c',
    ])
  })

  it('forwards the requested cwd when creating a session', async () => {
    const created = makeSession('c', 'Sessão 3')
    vi.mocked(createTerminalSession).mockResolvedValue(created)

    await useTerminalStore.getState().create({ cwd: '/home/demo/proj' })

    expect(createTerminalSession).toHaveBeenCalledWith({
      cwd: '/home/demo/proj',
    })
  })

  it('renames a session and locks the title', async () => {
    vi.mocked(updateTerminalSession).mockResolvedValue({
      ...makeSession('a', 'Aba vim'),
      titleLocked: true,
    })

    await useTerminalStore.getState().rename('a', '  Aba vim  ')

    expect(updateTerminalSession).toHaveBeenCalledWith('a', {
      title: 'Aba vim',
      titleLocked: true,
    })
    expect(useTerminalStore.getState().sessions[0]?.title).toBe('Aba vim')
    expect(useTerminalStore.getState().sessions[0]?.titleLocked).toBe(true)
  })

  it('sets a custom icon', async () => {
    vi.mocked(updateTerminalSession).mockResolvedValue({
      ...makeSession('a', 'Sessão 1'),
      icon: 'Folder',
    })

    await useTerminalStore.getState().setIcon('a', 'Folder')

    expect(updateTerminalSession).toHaveBeenCalledWith('a', { icon: 'Folder' })
    expect(useTerminalStore.getState().sessions[0]?.icon).toBe('Folder')
  })

  it('sets a background color', async () => {
    vi.mocked(updateTerminalSession).mockResolvedValue({
      ...makeSession('a', 'Sessão 1'),
      background: 'gray-black',
    })

    await useTerminalStore.getState().setBackground('a', 'gray-black')

    expect(updateTerminalSession).toHaveBeenCalledWith('a', {
      background: 'gray-black',
    })
    expect(useTerminalStore.getState().sessions[0]?.background).toBe(
      'gray-black',
    )
  })

  it('clears custom icon and title lock', async () => {
    vi.mocked(updateTerminalSession).mockResolvedValue(
      makeSession('a', 'Sessão 1'),
    )

    await useTerminalStore.getState().clearCustomization('a')

    expect(updateTerminalSession).toHaveBeenCalledWith('a', { clear: true })
  })

  it('auto-renames running sessions from meta frames', async () => {
    vi.useFakeTimers()
    vi.mocked(updateTerminalSession).mockResolvedValue(
      makeSession('a', 'vim'),
    )

    useTerminalStore.getState().updateMeta('a', {
      command: 'vim',
      path: '/home/demo/proj',
      home: '/home/demo',
    })

    const session = useTerminalStore
      .getState()
      .sessions.find((s) => s.id === 'a')
    expect(session?.title).toBe('vim')

    vi.advanceTimersByTime(700)

    expect(updateTerminalSession).toHaveBeenCalledWith('a', {
      title: 'vim',
    })
  })

  it('keeps shell titles pointed at the working directory', () => {
    useTerminalStore.getState().updateMeta('a', {
      command: 'zsh',
      path: '/home/demo/proj',
      home: '/home/demo',
    })

    const session = useTerminalStore
      .getState()
      .sessions.find((s) => s.id === 'a')
    expect(session?.title).toBe('~/proj')
    expect(useTerminalStore.getState().stickyCommands.a).toBeUndefined()
  })

  it('keeps the sticky command while the shell is idle', () => {
    useTerminalStore.getState().updateMeta('a', {
      command: 'vim',
      path: '/home/demo/proj',
      home: '/home/demo',
    })
    useTerminalStore.getState().updateMeta('a', {
      command: 'zsh',
      path: '/home/demo/proj',
      home: '/home/demo',
    })

    const session = useTerminalStore
      .getState()
      .sessions.find((s) => s.id === 'a')
    expect(session?.title).toBe('vim')
  })

  it('does not auto-rename sessions with a locked title', () => {
    useTerminalStore.setState({
      sessions: [
        { ...makeSession('a', 'Título fixo'), titleLocked: true },
        makeSession('b', 'Sessão 2'),
      ],
    })

    useTerminalStore.getState().updateMeta('a', {
      command: 'vim',
      path: '/home/demo/proj',
      home: '/home/demo',
    })

    expect(
      useTerminalStore.getState().sessions.find((s) => s.id === 'a')?.title,
    ).toBe('Título fixo')
    expect(updateTerminalSession).not.toHaveBeenCalled()
  })

  it('cancels pending patches and drops meta caches when removing', async () => {
    vi.useFakeTimers()
    vi.mocked(updateTerminalSession).mockResolvedValue(
      makeSession('a', 'vim'),
    )

    useTerminalStore.getState().updateMeta('a', {
      command: 'vim',
      path: '/home/demo/proj',
      home: '/home/demo',
    })
    await useTerminalStore.getState().remove('a')

    vi.advanceTimersByTime(700)

    expect(killTerminalSession).toHaveBeenCalledWith('a')
    expect(updateTerminalSession).not.toHaveBeenCalled()
    expect(useTerminalStore.getState().meta.a).toBeUndefined()
  })
})