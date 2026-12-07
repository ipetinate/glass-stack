import { useEffect, useRef } from 'react'

import type { TerminalExitInfo, TerminalSession } from '../api/terminal'
import { getTerminalConnection } from '../connection/terminalConnection'
import { exitReasonMessage } from '../functions/messages'
import { useTerminalStore } from '../store/terminal.store'

type TerminalSessionProps = {
  session: TerminalSession
  onExit: (exit: TerminalExitInfo) => void
  onRequestClose: () => void
}

export function TerminalSession({
  session,
  onExit,
  onRequestClose,
}: TerminalSessionProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onExitRef = useRef(onExit)
  const updateMeta = useTerminalStore((state) => state.updateMeta)

  useEffect(() => {
    onExitRef.current = onExit
  }, [onExit])

  useEffect(() => {
    if (session.status !== 'running') return

    const container = containerRef.current
    if (!container) return

    const connection = getTerminalConnection(session)
    connection.onExit((exit) => onExitRef.current(exit))
    connection.onMeta((info) => updateMeta(session.id, info))
    connection.attach(container)
    const applyBackground = () =>
      connection.applyBackground(session.background ?? '')
    applyBackground()
    const themeObserver = new MutationObserver(applyBackground)
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })

    return () => {
      themeObserver.disconnect()
      connection.detach()
    }
  }, [session, updateMeta])

  if (session.status !== 'running') {
    return (
      <SessionFinishedOverlay
        message={exitReasonMessage(session)}
        onClose={onRequestClose}
      />
    )
  }

  return <div ref={containerRef} className="h-full w-full" />
}

function SessionFinishedOverlay({
  message,
  onClose,
}: {
  message: string
  onClose: () => void
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-5 bg-black px-8 text-center font-mono text-sm text-emerald-300/90">
      <p>{message}</p>
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg border border-emerald-300/30 px-4 py-1.5 text-emerald-300/90 transition-colors hover:bg-emerald-300/10"
      >
        Close session
      </button>
    </div>
  )
}
