import {
  Copy,
  Eraser,
  Pencil,
  Plus,
  SquarePlus,
  SquareTerminal,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useHotkeys } from '@tanstack/react-hotkeys'

import { Tabs, type TabItem } from '@/core/components/foundation/Tabs'
import {
  Drawer,
  DrawerBody,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/core/components/foundation/Drawer'
import {
  IconPicker,
  resolveIconName,
} from '@/core/components/foundation/IconPicker'
import type { IconName } from '@/core/types'
import { Button } from '@/core/components/ui/Button'
import type { ContextMenuItem } from '@/core/components/ui/context-menu'
import { Window } from '@/core/components/foundation/Window'
import { useUnsavedChanges } from '@/core/hooks/useUnsavedChanges'

import type { TerminalExitInfo, TerminalSession } from '../../api/terminal'
import { BackgroundPicker } from '../../components/BackgroundPicker'
import { resolveBackgroundColor } from '../../backgrounds'
import { TerminalSession as TerminalSessionView } from '../../components/TerminalSession'
import { terminateTerminalConnection } from '../../connection/terminalConnection'
import { displayPath } from '../../functions/titles'
import { useTerminalStore } from '../../store/terminal.store'

const CLOSE_CONFIRM_MESSAGE =
  'Closing this terminal session will lose its history.'

export function TerminalPage() {
  const navigate = useNavigate()
  const { confirmClose, setHasUnsavedChanges } = useUnsavedChanges({
    scope: 'Terminal',
    confirmMessage: CLOSE_CONFIRM_MESSAGE,
  })

  const [failure, setFailure] = useState('')
  const sessions = useTerminalStore((state) => state.sessions)

  useEffect(() => {
    setHasUnsavedChanges(sessions.some((s) => s.status === 'running'))
  }, [sessions, setHasUnsavedChanges])

  const meta = useTerminalStore((state) => state.meta)
  const hydrate = useTerminalStore((state) => state.hydrate)
  const create = useTerminalStore((state) => state.create)
  const remove = useTerminalStore((state) => state.remove)
  const updateExit = useTerminalStore((state) => state.updateExit)
  const rename = useTerminalStore((state) => state.rename)
  const setIcon = useTerminalStore((state) => state.setIcon)
  const setBackground = useTerminalStore((state) => state.setBackground)
  const clearCustomization = useTerminalStore(
    (state) => state.clearCustomization,
  )

  const [activeTabId, setActiveTabId] = useState<string | undefined>(undefined)
  const [pinnedTabIds, setPinnedTabIds] = useState<Set<string>>(() => new Set())
  const [editingTabId, setEditingTabId] = useState<string | undefined>(
    undefined,
  )
  const [draftTitle, setDraftTitle] = useState('')
  const [draftIcon, setDraftIcon] = useState<IconName | ''>('SquareTerminal')
  const [draftBackground, setDraftBackground] = useState('')

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  const handleExit = (id: string, exit: TerminalExitInfo) => {
    updateExit(id, exit)
  }

  const closeSession = async (session: TerminalSession) => {
    setFailure('')
    try {
      await remove(session.id)
    } catch {
      setFailure('Could not close the session. Please try again.')
      return
    }
    terminateTerminalConnection(session.id)
    setActiveTabId((current) => (current === session.id ? undefined : current))
    setPinnedTabIds((current) => {
      const next = new Set(current)
      next.delete(session.id)
      return next
    })
  }

  const editingSession = sessions.find((session) => session.id === editingTabId)

  const tabs = useMemo<TabItem[]>(
    () =>
      sessions.map((session) => ({
        id: session.id,
        title: !session.titleLocked && /^(Sessão|Session) [0-9]+$/.test(session.title)
          ? displayPath(session.cwd ?? '', meta[session.id]?.home) || '~'
          : session.title,
        icon: resolveIconName(session.icon),
        pinned: pinnedTabIds.has(session.id),
        content: (
          <TerminalSessionView
            key={session.id}
            session={session}
            onExit={(exit) => handleExit(session.id, exit)}
            onRequestClose={() => void closeSession(session)}
          />
        ),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, pinnedTabIds, meta],
  )

  const handleNewSession = async (cwd?: string) => {
    try {
      const session = await create({ cwd })
      setActiveTabId(session.id)
    } catch {
      setFailure('Could not create the session. Please try again.')
    }
  }

  useHotkeys([{ hotkey: 'Mod+N', callback: () => void handleNewSession() }], {
    preventDefault: true,
  })

  const handleClose = () => {
    if (!confirmClose()) return
    navigate('/')
  }

  const handleTabChange = (nextTabs: TabItem[]) => {
    const closedIds = new Set(
      sessions
        .map((s) => s.id)
        .filter((id) => !nextTabs.some((t) => t.id === id)),
    )

    for (const id of closedIds) {
      const session = sessions.find((s) => s.id === id)

      if (session) void closeSession(session)
    }
  }

  const openEditTab = (tab: TabItem) => {
    const session = sessions.find((s) => s.id === tab.id)
    setEditingTabId(tab.id)
    setDraftTitle(session?.title ?? '')
    setDraftIcon(resolveIconName(tab.icon))
    setDraftBackground(session?.background ?? '')
  }

  const handleCopyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path)
    } catch {
      // clipboard unavailable; ignore
    }
  }

  const tabMenuItems = (tab: TabItem): ContextMenuItem[] => {
    const session = sessions.find((s) => s.id === tab.id)
    const path = meta[tab.id]?.path || session?.cwd
    const hasCustomization = Boolean(
      session && (session.titleLocked || session.icon || session.background),
    )

    return [
      {
        id: 'rename',
        label: 'Configure',
        icon: Pencil,
        onSelect: () => openEditTab(tab),
      },
      {
        id: 'new-in-path',
        label: 'New tab here',
        icon: SquarePlus,
        disabled: !path,
        onSelect: () => void handleNewSession(path),
      },
      {
        id: 'copy-path',
        label: 'Copy PWD',
        icon: Copy,
        disabled: !path,
        onSelect: () => void handleCopyPath(path ?? ''),
      },
      {
        id: 'clear-customization',
        label: 'Clear customization',
        icon: Eraser,
        disabled: !hasCustomization,
        onSelect: () => void clearCustomization(tab.id),
      },
    ]
  }

  const handleSaveEdit = async () => {
    if (!editingSession) return

    const trimmed = draftTitle.trim()
    const titleChanged = Boolean(trimmed) && trimmed !== editingSession.title
    const iconChanged = draftIcon !== resolveIconName(editingSession.icon)
    const backgroundChanged =
      draftBackground !== (editingSession.background ?? '')

    try {
      if (titleChanged) await rename(editingSession.id, trimmed)
      if (iconChanged) await setIcon(editingSession.id, draftIcon)
      if (backgroundChanged)
        await setBackground(editingSession.id, draftBackground)
    } finally {
      setEditingTabId(undefined)
    }
  }

  const activeSession =
    sessions.find((session) => session.id === activeTabId) ?? sessions[0]

  const activeBackgroundColor = resolveBackgroundColor(
    activeSession?.background,
  )

  return (
    <Window
      title="Terminal"
      icon={SquareTerminal}
      canMaximize
      onClose={handleClose}
      className="h-full max-md:max-w-full max-md:p-2"
      actions={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void handleNewSession()}
        >
          <Plus className="size-4" />
          New session
        </Button>
      }
    >
      {failure && <p role="alert">{failure}</p>}
      <Tabs
        listClassName="overflow-x-auto max-md:pl-0 max-md:[&>div]:min-w-28 max-md:[&>div]:px-1 max-md:[&>div]:gap-1 max-md:[&_[role=tab]>svg]:hidden max-md:[&_[role=tab]]:text-xs"
        allowPin
        allowClose
        tabs={tabs}
        activeTabId={activeSession?.id}
        onActiveTabChange={setActiveTabId}
        onTabsChange={handleTabChange}
        onTabPinChange={(tab, pinned) => {
          setPinnedTabIds((current) => {
            const next = new Set(current)
            if (pinned) next.add(tab.id)
            else next.delete(tab.id)
            return next
          })
        }}
        tabMenuItems={tabMenuItems}
        closeConfirmation={{
          when: (tab) =>
            sessions.find((session) => session.id === tab.id)?.status ===
            'running',
          title: (tab) => `Close "${tab.title}"?`,
          description: () => CLOSE_CONFIRM_MESSAGE,
        }}
        panelContentClassName="p-2"
        panelClassName="before:bg-transparent bg-transparent dark:before:bg-transparent dark:bg-transparent"
        panelStyle={
          activeSession?.background
            ? { backgroundColor: activeBackgroundColor }
            : undefined
        }
      />

      <Drawer
        open={Boolean(editingSession)}
        onOpenChange={(open) => {
          if (!open) setEditingTabId(undefined)
        }}
      >
        <DrawerHeader>
          <DrawerTitle>Configure tab</DrawerTitle>
          {editingSession && (
            <DrawerDescription>
              {displayPath(
                meta[editingSession.id]?.path,
                meta[editingSession.id]?.home,
              )}
            </DrawerDescription>
          )}
        </DrawerHeader>

        <DrawerBody>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[#151A21]/70 dark:text-white/70">
              Name
            </span>
            <input
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              placeholder="Tab name"
              className="w-full rounded-xl border border-black/10 bg-white/40 px-3 py-2 text-sm text-[#151A21] placeholder:text-[#151A21]/40 focus:outline-none focus:ring-2 focus:ring-cyan-300/70 dark:border-white/15 dark:bg-white/5 dark:text-white dark:placeholder:text-white/40"
            />
          </label>

          <div className="mt-5 flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[#151A21]/70 dark:text-white/70">
              Icon
            </span>
            <IconPicker value={draftIcon} onChange={setDraftIcon} />
          </div>

          <div className="mt-5 flex flex-col gap-1.5">
            <span className="text-sm font-medium text-[#151A21]/70 dark:text-white/70">
              Background color
            </span>
            <BackgroundPicker
              value={draftBackground}
              onChange={setDraftBackground}
            />
          </div>
        </DrawerBody>

        <DrawerFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setEditingTabId(undefined)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={() => void handleSaveEdit()}>
            Save
          </Button>
        </DrawerFooter>
      </Drawer>
    </Window>
  )
}
