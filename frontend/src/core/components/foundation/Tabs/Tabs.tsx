import { useUnsavedChanges } from '@/core/hooks/useUnsavedChanges'
import {
  useMemo,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react'

import { BackgroundBlur } from '@/core/components/ui/BackgroundBlur'
import { ConfirmPopover } from '@/core/components/ui/ConfirmPopover'
import {
  ContextMenu,
  type ContextMenuItem,
} from '@/core/components/ui/context-menu'
import { Pin, PinOff } from 'lucide-react'

import type { IconName } from '@/core/types'
import { cn } from '@/core/functions/class-name'
import { TabTrigger } from './TabTrigger'
import { sortTabs } from './Tabs.functions'

export type TabItem = {
  id: string
  title: string
  content?: ReactNode
  icon?: IconName
  closeUnsavedChangesScope?: string
  pinned?: boolean
}

export type TabCloseConfirmation =
  | boolean
  | {
      when?: (tab: TabItem) => boolean
      title?: (tab: TabItem) => ReactNode
      description?: (tab: TabItem) => ReactNode
    }

export type TabsProps = {
  tabs: TabItem[]
  activeTabId?: string
  defaultActiveTabId?: string
  allowClose?: boolean
  allowPin?: boolean
  iconOnly?: boolean
  className?: string
  listClassName?: string
  panelClassName?: string
  panelContentClassName?: string
  panelStyle?: CSSProperties
  tabsStartClassName?: string
  tabMenuItems?: (tab: TabItem) => ContextMenuItem[]
  closeConfirmation?: TabCloseConfirmation
  onActiveTabChange?: (tabId: string) => void
  onTabsChange?: (tabs: TabItem[]) => void
  onTabClose?: (tab: TabItem) => void
  onTabPinChange?: (tab: TabItem, pinned: boolean) => void
  renderPanel?: (tab: TabItem) => ReactNode
}

export function Tabs({
  tabs,
  activeTabId,
  defaultActiveTabId,
  allowClose = false,
  allowPin = false,
  iconOnly = false,
  className,
  listClassName,
  panelClassName,
  panelContentClassName,
  panelStyle,
  tabsStartClassName = 'pl-10',
  tabMenuItems,
  closeConfirmation,
  onActiveTabChange,
  onTabsChange,
  onTabClose,
  onTabPinChange,
  renderPanel,
}: TabsProps) {
  const [internalTabs, setInternalTabs] = useState(tabs)
  const [internalActiveTabId, setInternalActiveTabId] = useState(
    defaultActiveTabId ?? tabs[0]?.id,
  )
  const [menu, setMenu] = useState<{
    tabId: string
    x: number
    y: number
  } | null>(null)
  const [pendingClose, setPendingClose] = useState<{
    tabId: string
    anchor: Element
  } | null>(null)
  const { confirmClose } = useUnsavedChanges()

  const currentTabs = onTabsChange ? tabs : internalTabs
  const currentActiveTabId = activeTabId ?? internalActiveTabId
  const sortedTabs = useMemo(() => sortTabs(currentTabs), [currentTabs])
  const activeTab =
    currentTabs.find((tab) => tab.id === currentActiveTabId) ?? sortedTabs[0]

  const commitTabs = (nextTabs: TabItem[]) => {
    if (onTabsChange) {
      onTabsChange(nextTabs)
      return
    }

    setInternalTabs(nextTabs)
  }

  const activateTab = (tabId: string) => {
    if (!activeTabId) {
      setInternalActiveTabId(tabId)
    }

    onActiveTabChange?.(tabId)
  }

  const commitClose = (tab: TabItem) => {
    const nextTabs = currentTabs.filter(
      (currentTab) => currentTab.id !== tab.id,
    )

    commitTabs(nextTabs)
    onTabClose?.(tab)

    if (tab.id === currentActiveTabId) {
      const nextActiveTab = sortTabs(nextTabs)[0]

      if (nextActiveTab) {
        activateTab(nextActiveTab.id)
      }
    }
  }

  const closeTab = (tab: TabItem, event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (closeConfirmation) {
      const shouldConfirm =
        typeof closeConfirmation === 'boolean' ||
        (closeConfirmation.when?.(tab) ?? true)
      if (shouldConfirm) {
        setPendingClose({ tabId: tab.id, anchor: event.currentTarget })
        return
      }
    } else if (!confirmClose(tab.closeUnsavedChangesScope)) {
      return
    }
    commitClose(tab)
  }

  const togglePinned = (tab: TabItem) => {
    const pinned = !tab.pinned
    const nextTabs = currentTabs.map((currentTab) =>
      currentTab.id === tab.id ? { ...currentTab, pinned } : currentTab,
    )

    commitTabs(nextTabs)
    onTabPinChange?.(tab, pinned)
  }

  const openContextMenu = (tab: TabItem, event: MouseEvent<HTMLElement>) => {
    if (!allowPin && !tabMenuItems?.(tab).length) return
    event.preventDefault()
    setMenu({ tabId: tab.id, x: event.clientX, y: event.clientY })
  }

  const menuTab = currentTabs.find((tab) => tab.id === menu?.tabId)
  const menuItems: ContextMenuItem[] = menuTab
    ? [
        ...(allowPin
          ? [
              {
                id: 'pin',
                label: menuTab.pinned ? 'Unpin tab' : 'Pin tab',
                icon: menuTab.pinned ? PinOff : Pin,
                onSelect: () => togglePinned(menuTab),
              },
            ]
          : []),
        ...(tabMenuItems?.(menuTab) ?? []),
      ]
    : []
  const pendingTab = currentTabs.find((tab) => tab.id === pendingClose?.tabId)
  const confirmationOptions =
    closeConfirmation && typeof closeConfirmation !== 'boolean'
      ? closeConfirmation
      : undefined

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      <div
        role="tablist"
        aria-orientation="horizontal"
        className={cn(
          'flex h-10 shrink-0 items-end overflow-hidden',
          tabsStartClassName,
          listClassName,
        )}
      >
        {sortedTabs.map((tab) => {
          const selected = tab.id === activeTab?.id

          return (
            <TabTrigger
              key={tab.id}
              id={tab.id}
              title={tab.title}
              icon={tab.icon}
              selected={selected}
              allowClose={allowClose}
              iconOnly={iconOnly}
              onActivate={() => activateTab(tab.id)}
              onClose={(event) => closeTab(tab, event)}
              onContextMenu={(event) => openContextMenu(tab, event)}
            />
          )
        })}
      </div>

      <BackgroundBlur
        as="div"
        id={activeTab ? `${activeTab.id}-panel` : undefined}
        role="tabpanel"
        aria-labelledby={activeTab ? `${activeTab.id}-tab` : undefined}
        className={cn(
          'min-h-0 flex-1 rounded-b-xl rounded-tl-xl rounded-tr-xl border border-white/70 bg-white/68 p-0 shadow-none dark:border-0 dark:bg-black/25',
          panelClassName,
        )}
        style={panelStyle}
      >
        <div
          className={cn(
            'h-full min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain p-10',
            panelContentClassName,
          )}
        >
          {renderPanel ? renderPanel(activeTab) : activeTab?.content}
        </div>
      </BackgroundBlur>
      <ContextMenu
        open={Boolean(menuTab && menuItems.length)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={menuItems}
        onClose={() => setMenu(null)}
      />
      {pendingTab && pendingClose && (
        <ConfirmPopover
          open
          onOpenChange={(open) => {
            if (!open) setPendingClose(null)
          }}
          anchor={pendingClose.anchor}
          title={confirmationOptions?.title?.(pendingTab) ?? 'Close tab?'}
          description={confirmationOptions?.description?.(pendingTab)}
          confirmLabel="Close"
          destructive
          onConfirm={() => commitClose(pendingTab)}
        />
      )}
    </div>
  )
}
