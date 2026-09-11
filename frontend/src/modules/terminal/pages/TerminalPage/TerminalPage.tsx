import { Plus, SquareTerminal } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Tabs, type TabItem } from '@/core/components/foundation/Tabs'
import { Button } from '@/core/components/ui/Button'
import { Window } from '@/core/components/foundation/Window'
import { useUnsavedChanges } from '@/core/hooks/useUnsavedChanges'

import { createTerminalTab } from './TerminalPage.tabs'

export function TerminalPage() {
  const navigate = useNavigate()
  const { confirmClose } = useUnsavedChanges({ scope: 'Terminal' })

  const [tabs, setTabs] = useState<TabItem[]>(() => [createTerminalTab()])
  const [activeTabId, setActiveTabId] = useState(() => tabs[0]?.id)

  const handleClose = () => {
    if (!confirmClose()) return

    navigate('/')
  }

  const handleNewSession = () => {
    const tab = createTerminalTab()

    setTabs((current) => [...current, tab])
    setActiveTabId(tab.id)
  }

  return (
    <Window
      title="Terminal"
      icon={SquareTerminal}
      canMaximize
      onClose={handleClose}
      className="h-full"
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={handleNewSession}>
          <Plus className="size-4" />
          Nova sessão
        </Button>
      }
    >
      <Tabs
        allowPin
        allowClose
        tabs={tabs}
        activeTabId={activeTabId}
        onActiveTabChange={setActiveTabId}
        onTabsChange={setTabs}
      />
    </Window>
  )
}