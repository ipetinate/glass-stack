import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { useUnsavedChangesStore } from '@/core/stores/unsaved-changes/unsaved-changes'

import { Tabs, type TabItem } from './Tabs'

const tabs: TabItem[] = [
  {
    id: 'general',
    title: 'General',
    icon: 'Settings',
    content: <div>General content</div>,
  },
  {
    id: 'appearance',
    title: 'Appearence',
    icon: 'Palette',
    content: <div>Appearance content</div>,
  },
  {
    id: 'services',
    title: 'Services',
    icon: 'Server',
    content: <div>Services content</div>,
  },
]

describe('Tabs', () => {
  it('renders icon-name tabs and switches panels', async () => {
    const user = userEvent.setup()

    const { container } = render(<Tabs tabs={tabs} />)

    expect(container.querySelector('[role="tablist"]')).toHaveClass('pl-10')
    const tabPanel = container.querySelector('[role="tabpanel"]')

    expect(tabPanel).toHaveClass('overflow-hidden')
    expect(tabPanel?.firstElementChild).toHaveClass(
      'overflow-y-auto',
      'overflow-x-hidden',
      'overscroll-contain',
    )
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
    expect(screen.getByText('General content')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Services' }))

    expect(screen.getByText('Services content')).toBeInTheDocument()
  })

  it('moves pinned tabs to the right by pin order', async () => {
    const user = userEvent.setup()

    render(<Tabs tabs={tabs} allowPin />)

    fireEvent.contextMenu(screen.getByRole('tab', { name: 'Services' }), {
      clientX: 200,
      clientY: 120,
    })

    await user.click(await screen.findByRole('menuitem', { name: 'Pin tab' }))

    const renderedTabs = screen.getAllByRole('tab')
    const lastTab = renderedTabs[renderedTabs.length - 1]

    expect(lastTab).toHaveAccessibleName('Services')
  })

  it('invokes tabMenuItems actions from the context menu', async () => {
    const user = userEvent.setup()
    const onRename = vi.fn()

    render(
      <Tabs
        tabs={tabs}
        tabMenuItems={() => [
          {
            id: 'rename',
            label: 'Renomear',
            onSelect: onRename,
          },
        ]}
      />,
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: 'Services' }), {
      clientX: 200,
      clientY: 120,
    })

    await user.click(await screen.findByRole('menuitem', { name: 'Renomear' }))

    expect(onRename).toHaveBeenCalledTimes(1)
  })

  it('asks before closing tabs with unsaved changes', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    vi.spyOn(window, 'confirm').mockReturnValue(false)
    useUnsavedChangesStore.getState().setUnsavedChanges('general-tab', true)

    render(
      <Tabs
        allowClose
        onTabClose={onTabClose}
        tabs={[
          {
            ...tabs[0],
            closeUnsavedChangesScope: 'general-tab',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))

    expect(window.confirm).toHaveBeenCalled()
    expect(onTabClose).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
  })

  it('can render icon-only tabs', () => {
    render(<Tabs tabs={tabs} iconOnly />)

    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'General' })).toHaveClass('flex')
  })

  it('shows a confirm popover before closing when closeConfirmation is enabled', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    render(
      <Tabs
        allowClose
        onTabClose={onTabClose}
        closeConfirmation={{
          title: (tab) => `Close "${tab.title}"?`,
          description: (tab) => `${tab.title} history will be lost.`,
        }}
        tabs={tabs}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))

    expect(screen.getByText('Close "General"?')).toBeInTheDocument()
    expect(
      screen.getByText('General history will be lost.'),
    ).toBeInTheDocument()
    expect(onTabClose).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
  })

  it('keeps the tab when the close confirmation is cancelled', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    render(
      <Tabs allowClose onTabClose={onTabClose} closeConfirmation tabs={tabs} />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onTabClose).not.toHaveBeenCalled()
    expect(screen.getByRole('tab', { name: 'General' })).toBeInTheDocument()
  })

  it('closes the tab after confirming', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    render(
      <Tabs allowClose onTabClose={onTabClose} closeConfirmation tabs={tabs} />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(onTabClose).toHaveBeenCalledTimes(1)
    expect(onTabClose).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'general' }),
    )
    expect(
      screen.queryByRole('tab', { name: 'General' }),
    ).not.toBeInTheDocument()
  })

  it('skips the confirmation when the when predicate returns false', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    render(
      <Tabs
        allowClose
        onTabClose={onTabClose}
        closeConfirmation={{ when: () => false }}
        tabs={tabs}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))

    expect(onTabClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Close tab?')).not.toBeInTheDocument()
  })

  it('does not rely on the native confirm when closeConfirmation is enabled', async () => {
    const user = userEvent.setup()
    const onTabClose = vi.fn()

    vi.spyOn(window, 'confirm').mockReturnValue(false)
    useUnsavedChangesStore.getState().setUnsavedChanges('general-tab', true)

    render(
      <Tabs
        allowClose
        onTabClose={onTabClose}
        closeConfirmation
        tabs={[
          {
            ...tabs[0],
            closeUnsavedChangesScope: 'general-tab',
          },
        ]}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Close General' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))

    expect(window.confirm).not.toHaveBeenCalled()
    expect(onTabClose).toHaveBeenCalledTimes(1)
  })
})
