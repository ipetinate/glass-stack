import type { TerminalSession } from '../api/terminal'

const EXITED_MESSAGE = 'The terminal process ended.'

export function exitReasonMessage(session: TerminalSession): string {
  if (session.exitMessage) {
    return session.exitMessage
  }
  return EXITED_MESSAGE
}