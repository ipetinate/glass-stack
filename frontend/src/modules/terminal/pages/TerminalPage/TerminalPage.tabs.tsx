import type { TabItem } from '@/core/components/foundation/Tabs'

let nextSessionNumber = 1

export function createTerminalTab(): TabItem {
  const sessionNumber = nextSessionNumber++
  const id = `session-${sessionNumber}`

  return {
    id,
    title: `Sessão ${sessionNumber}`,
    icon: 'SquareTerminal',
    content: <TerminalSession sessionNumber={sessionNumber} />,
  }
}

function TerminalSession({ sessionNumber }: { sessionNumber: number }) {
  return (
    <div className="flex h-full flex-col rounded-xl bg-[#0B1117] p-4 font-mono text-sm">
      <div className="flex items-center justify-between text-xs text-white/40">
        <span>Sessão {sessionNumber}</span>
        <span>aguardando PTY (WebSocket) - backlog US-020</span>
      </div>
      <div className="mt-6 text-emerald-300/90">
        <p>GlassStack Terminal {sessionNumber}</p>
        <p className="mt-2 flex items-center gap-1">
          <span>ipetinate@glassstack:~$</span>
          <span className="inline-block h-4 w-2 animate-pulse bg-emerald-300/80" />
        </p>
      </div>
    </div>
  )
}