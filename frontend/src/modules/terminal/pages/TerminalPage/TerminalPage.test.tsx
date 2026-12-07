import { fireEvent, screen, waitFor } from '@testing-library/react'
import { parseHotkey } from '@tanstack/react-hotkeys'
import { Route, Routes } from 'react-router'
import { describe, expect, it, vi, beforeEach } from 'vitest'

import { renderWithRouter } from '@/test/renderWithRouter'

import {
  createTerminalSession,
  getTerminalSessions,
  killTerminalSession,
  updateTerminalSession,
  type TerminalSession,
} from '../../api/terminal'
import { TerminalPage } from './TerminalPage'

vi.mock('@/modules/terminal/api/terminal', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/modules/terminal/api/terminal')>()
  return {
    ...actual,
    getTerminalSessions: vi.fn(),
    createTerminalSession: vi.fn(),
    killTerminalSession: vi.fn().mockResolvedValue(undefined),
    updateTerminalSession: vi.fn(),
  }
})

vi.mock('@/modules/terminal/components/TerminalSession', () => {
  const React = require('react') as typeof import('react')
  return {
    TerminalSession: (props: { session?: { id: string } }) =>
      React.createElement('div', {
        'data-testid': 'terminal-session-mock',
        'data-session-id': props.session?.id,
      }),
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

function renderPage() {
  return renderWithRouter(
    <Routes>
      <Route path="/terminal" element={<TerminalPage />} />
    </Routes>,
    { route: '/terminal' },
  )
}

beforeEach(() => {
  vi.mocked(getTerminalSessions).mockResolvedValue({
    sessions: [makeSession('a', 'Shell 1'), makeSession('b', 'Shell 2')],
  })
  vi.mocked(createTerminalSession).mockResolvedValue(
    makeSession('c', 'Shell 3'),
  )
  vi.mocked(updateTerminalSession).mockImplementation((id, input) =>
    Promise.resolve({
      ...makeSession(id, input.title ?? 'Session'),
      ...(input.icon ? { icon: input.icon } : {}),
      ...(input.background !== undefined
        ? { background: input.background }
        : {}),
      ...(input.titleLocked ? { titleLocked: true } : {}),
    }),
  )
})

describe('TerminalPage', () => {
  it('shows unnumbered paths and closes only the middle one', async () => {
    vi.mocked(getTerminalSessions).mockResolvedValue({
      sessions: ['a', 'b', 'c'].map(id => makeSession(id, '~')),
    })
    renderPage()
    const buttons = await screen.findAllByRole('button', { name: 'Close ~' })
    expect(screen.getAllByRole('tab', { name: '~' })).toHaveLength(3)
    fireEvent.click(buttons[1]!)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2))
    expect(killTerminalSession).toHaveBeenCalledWith('b')
    expect(killTerminalSession).toHaveBeenCalledTimes(1)
  })

  it('renders the terminal window', async () => {
    renderPage()

    expect(
      screen.getByRole('heading', { name: 'Terminal' }),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 2/i }),
      ).toBeInTheDocument(),
    )
  })

  it('confirms before deleting a running session and preserves it on cancel', async () => {
    renderPage()
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close Shell 1' }))
    expect(screen.getByText('Close "Shell 1"?')).toBeInTheDocument()
    expect(killTerminalSession).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('tab', { name: /shell 1/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close Shell 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(killTerminalSession).toHaveBeenCalledWith('a'))
  })

  it('closes an exited session without a confirmation', async () => {
    vi.mocked(getTerminalSessions).mockResolvedValue({
      sessions: [{ ...makeSession('a', 'Shell 1'), status: 'exited' }],
    })
    renderPage()
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close Shell 1' }))
    await waitFor(() => expect(killTerminalSession).toHaveBeenCalledWith('a'))
    expect(screen.queryByText('Close "Shell 1"?')).not.toBeInTheDocument()
  })

  it('creates a new session with Cmd+N and appends the tab at the end', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 2/i }),
      ).toBeInTheDocument(),
    )

    const mod = parseHotkey('Mod+N')
    fireEvent.keyDown(document, {
      key: 'N',
      code: 'KeyN',
      metaKey: mod.meta,
      ctrlKey: mod.ctrl,
    })

    await waitFor(() => expect(createTerminalSession).toHaveBeenCalledTimes(1))

    await waitFor(() => {
      const tabs = screen
        .getAllByRole('tab')
        .map((tab) => tab.textContent?.trim())
      expect(tabs).toEqual(['Shell 1', 'Shell 2', 'Shell 3'])
    })
  })

  it('opens the context menu with per-tab actions', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))

    expect(
      screen.getByRole('menuitem', { name: 'Configure' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: 'New tab here' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('menuitem', { name: 'Copy PWD' }),
    ).toBeInTheDocument()
  })

  it('moves a pinned terminal tab to the right', async () => {
    renderPage()
    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin tab' }))

    expect(
      screen.getAllByRole('tab').map((tab) => tab.textContent?.trim()),
    ).toEqual(['Shell 2', 'Shell 1'])
  })

  it('renames a tab from the context menu through the edit drawer', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Configure' }))

    const nameInput = screen.getByPlaceholderText('Tab name')
    expect(nameInput).toHaveValue('Shell 1')

    fireEvent.change(nameInput, { target: { value: 'Aba custom' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(updateTerminalSession).toHaveBeenCalledWith('a', {
        title: 'Aba custom',
        titleLocked: true,
      }),
    )
  })

  it('creates a session in the tab working directory from the context menu', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'New tab here' }))

    await waitFor(() =>
      expect(createTerminalSession).toHaveBeenCalledWith({ cwd: '~' }),
    )
  })

  it('saves a background color from the edit drawer with transparent as the default', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Configure' }))

    const transparent = screen.getByRole('button', { name: 'Transparent' })
    expect(transparent).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Black' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(updateTerminalSession).toHaveBeenCalledWith('a', {
        background: 'gray-black',
      }),
    )
  })

  it('enables the customization action when only a background color is set', async () => {
    vi.mocked(getTerminalSessions).mockResolvedValue({
      sessions: [
        { ...makeSession('a', 'Shell 1'), background: 'cyan' },
        makeSession('b', 'Shell 2'),
      ],
    })
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))

    expect(
      screen.getByRole('menuitem', { name: 'Clear customization' }),
    ).not.toBeDisabled()
  })

  it('clears the customization from the context menu', async () => {
    vi.mocked(getTerminalSessions).mockResolvedValue({
      sessions: [
        { ...makeSession('a', 'Shell 1'), icon: 'Folder', titleLocked: true },
        makeSession('b', 'Shell 2'),
      ],
    })
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Clear customization' }),
    )

    await waitFor(() =>
      expect(updateTerminalSession).toHaveBeenCalledWith('a', { clear: true }),
    )
  })

  it('disables the customization action when nothing is customized', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    fireEvent.contextMenu(screen.getByRole('tab', { name: /shell 1/i }))

    expect(
      screen.getByRole('menuitem', { name: 'Clear customization' }),
    ).toBeDisabled()
  })

  it('remounts the session view when switching tabs so terminals do not share a screen', async () => {
    renderPage()

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /shell 1/i }),
      ).toBeInTheDocument(),
    )

    const firstPanel = screen.getByTestId('terminal-session-mock')
    expect(firstPanel).toHaveAttribute('data-session-id', 'a')

    fireEvent.click(screen.getByRole('tab', { name: /shell 2/i }))

    const secondPanel = await waitFor(() =>
      screen.getByTestId('terminal-session-mock'),
    )
    expect(secondPanel).toHaveAttribute('data-session-id', 'b')
    expect(secondPanel).not.toBe(firstPanel)
  })
})
