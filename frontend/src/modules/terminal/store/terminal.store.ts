import { create } from 'zustand'

import {
  createTerminalSession as apiCreateSession,
  getTerminalSessions,
  killTerminalSession,
  updateTerminalSession,
  type TerminalExitInfo,
  type TerminalMeta,
  type TerminalSession,
} from '../api/terminal'
import { autoTitle } from '../functions/titles'

export const AUTO_TITLE_PATCH_DELAY_MS = 600

const pendingTitlePatches = new Map<string, number>()

type TerminalState = {
  sessions: TerminalSession[]
  hydrated: boolean
  hydrating: boolean
  error?: string
  meta: Record<string, TerminalMeta>
  stickyCommands: Record<string, string>
  hydrate: () => Promise<void>
  create: (input?: { cwd?: string }) => Promise<TerminalSession>
  remove: (id: string) => Promise<void>
  updateExit: (id: string, exit: TerminalExitInfo) => void
  updateMeta: (id: string, info: TerminalMeta) => void
  rename: (id: string, title: string) => Promise<void>
  setIcon: (id: string, icon: string) => Promise<void>
  setBackground: (id: string, background: string) => Promise<void>
  clearCustomization: (id: string) => Promise<void>
}

function cancelPendingPatch(id: string): void {
  const timer = pendingTitlePatches.get(id)
  if (timer) {
    window.clearTimeout(timer)
    pendingTitlePatches.delete(id)
  }
}

function applySession(
  sessions: TerminalSession[],
  updated: TerminalSession,
): TerminalSession[] {
  return sessions.map((session) =>
    session.id === updated.id ? { ...session, ...updated } : session,
  )
}

function withoutKey<K extends string, V>(
  record: Record<K, V>,
  key: K,
): Record<K, V> {
  const next = { ...record }
  delete next[key]
  return next
}

export const useTerminalStore = create<TerminalState>((set, get) => ({
  sessions: [],
  hydrated: false,
  hydrating: false,
  meta: {},
  stickyCommands: {},

  hydrate: async () => {
    if (get().hydrating) return
    set({ hydrating: true })
    try {
      const payload = await getTerminalSessions()
      set({
        sessions: payload.sessions,
        hydrated: true,
        error: undefined,
      })
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? error.message
            : 'Falha ao listar sessões de terminal.',
      })
    } finally {
      set({ hydrating: false })
    }
  },

  create: async (input) => {
    const created = await apiCreateSession(input)
    set((state) => ({
      sessions: [...state.sessions, created],
      error: undefined,
    }))
    return created
  },

  remove: async (id) => {
    cancelPendingPatch(id)
    await killTerminalSession(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      meta: withoutKey(state.meta, id),
      stickyCommands: withoutKey(state.stickyCommands, id),
    }))
  },

  updateExit: (id, exit) => {
    cancelPendingPatch(id)
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id
          ? {
              ...session,
              status: 'exited',
              exitCode: exit.code,
              exitMessage: exit.message,
            }
          : session,
      ),
    }))
  },

  updateMeta: (id, info) => {
    const state = get()
    const session = state.sessions.find((s) => s.id === id)
    if (!session || session.status !== 'running') return

    const nextMeta = { ...state.meta, [id]: info }
    const locked = session.titleLocked ?? false
    let nextTitle = session.title
    let nextSticky = state.stickyCommands
    if (!locked) {
      const { title, sticky } = autoTitle(info, state.stickyCommands[id])
      nextSticky = { ...nextSticky }
      if (sticky) {
        nextSticky[id] = sticky
      } else {
        delete nextSticky[id]
      }
      nextTitle = title
    }

    set({
      meta: nextMeta,
      stickyCommands: nextSticky,
      sessions:
        nextTitle !== session.title
          ? state.sessions.map((s) => (s.id === id ? { ...s, title: nextTitle } : s))
          : state.sessions,
    })

    if (!locked && nextTitle !== session.title) {
      cancelPendingPatch(id)
      const timer = window.setTimeout(() => {
        pendingTitlePatches.delete(id)
        const current = useTerminalStore.getState().sessions.find(
          (s) => s.id === id,
        )
        if (
          !current ||
          current.titleLocked ||
          current.status !== 'running'
        ) {
          return
        }
        void updateTerminalSession(id, { title: current.title })
          .then((updated) => {
            useTerminalStore.setState((prev) => ({
              sessions: applySession(prev.sessions, updated),
            }))
          })
          .catch(() => {
            // transient; the next meta frame retries
          })
      }, AUTO_TITLE_PATCH_DELAY_MS)
      pendingTitlePatches.set(id, timer)
    }
  },

  rename: async (id, title) => {
    cancelPendingPatch(id)
    const trimmed = title.trim()
    if (!trimmed) return
    const updated = await updateTerminalSession(id, {
      title: trimmed,
      titleLocked: true,
    })
    set((state) => ({
      sessions: applySession(state.sessions, updated),
      error: undefined,
    }))
  },

  setIcon: async (id, icon) => {
    const updated = await updateTerminalSession(id, { icon })
    set((state) => ({
      sessions: applySession(state.sessions, updated),
      error: undefined,
    }))
  },

  setBackground: async (id, background) => {
    const updated = await updateTerminalSession(id, { background })
    set((state) => ({
      sessions: applySession(state.sessions, updated),
      error: undefined,
    }))
  },

  clearCustomization: async (id) => {
    cancelPendingPatch(id)
    const updated = await updateTerminalSession(id, { clear: true })
    set((state) => ({
      sessions: applySession(state.sessions, updated),
      error: undefined,
    }))
  },
}))

export const resetTerminalPatchState = (): void => {
  for (const timer of pendingTitlePatches.values()) {
    window.clearTimeout(timer)
  }
  pendingTitlePatches.clear()
}