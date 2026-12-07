import { describe, expect, it } from 'vitest'

import type { TerminalSession } from '../api/terminal'
import { TerminalConnection } from './terminalConnection'

const session: TerminalSession = {
  id: 't_test',
  title: 'teste',
  titleLocked: false,
  icon: '',
  background: '',
  cwd: '/Users/ipetinate',
  shell: '/bin/zsh',
  cols: 80,
  rows: 24,
  status: 'running',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  exitCode: -1,
  exitMessage: '',
}

describe('TerminalConnection.applyBackground', () => {
  it('uses dark foreground for dark preset ids', () => {
    const connection = new TerminalConnection(session)
    connection.applyBackground('gray-black')
    expect(connection.term.options.theme?.foreground).toBe('#e2e8f0')
  })

  it('uses light foreground for light preset ids', () => {
    const connection = new TerminalConnection(session)
    connection.applyBackground('gray-white')
    expect(connection.term.options.theme?.foreground).toBe('#1f2733')
  })

  it('keeps transparent default when empty', () => {
    const connection = new TerminalConnection(session)
    connection.applyBackground('')
    expect(connection.term.options.theme?.foreground).toBe('#1f2733')
    expect(connection.term.options.theme?.background).toBe('rgba(0, 0, 0, 0)')
  })

  it('uses a light foreground for transparent terminals in dark mode', () => {
    document.documentElement.classList.add('dark')
    const connection = new TerminalConnection(session)
    connection.applyBackground('')
    expect(connection.term.options.theme?.foreground).toBe('#e2e8f0')
    expect(connection.term.options.theme?.background).toBe('rgba(0, 0, 0, 0)')
  })
})
