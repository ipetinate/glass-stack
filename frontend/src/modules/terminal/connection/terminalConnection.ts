import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

import {
  TERMINAL_SUBPROTOCOL,
  terminalWebSocket,
  type TerminalExitInfo,
  type TerminalMeta,
  type TerminalSession,
} from '../api/terminal'
import { isDarkBackgroundColor, resolveBackgroundColor } from '../backgrounds'

const LIGHT_FOREGROUND = '#1f2733'
const DARK_FOREGROUND = '#e2e8f0'

export const FRAME_INPUT = 0x00
export const FRAME_RESIZE = 0x01
export const FRAME_PING = 0x02
export const FRAME_OUTPUT = 0x03
export const FRAME_PONG = 0x04
export const FRAME_EXIT = 0x05
export const FRAME_REPLAY = 0x06
export const FRAME_RESET = 0x07
export const FRAME_META = 0x08

const PING_INTERVAL_MS = 25_000
const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 30_000
const FIRST_FRAME_TIMEOUT_MS = 8_000

const textEncoder = new TextEncoder()

function resizeFrame(cols: number, rows: number): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(5)
  frame[0] = FRAME_RESIZE
  frame[1] = (cols >> 8) & 0xff
  frame[2] = cols & 0xff
  frame[3] = (rows >> 8) & 0xff
  frame[4] = rows & 0xff
  return frame
}

function inputFrame(data: string): Uint8Array<ArrayBuffer> {
  const bytes = textEncoder.encode(data)
  const frame = new Uint8Array(bytes.length + 1)
  frame[0] = FRAME_INPUT
  frame.set(bytes, 1)
  return frame
}

export class TerminalConnection {
  readonly sessionId: string

  term = new Terminal({
    cursorBlink: true,
    allowTransparency: true,
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    fontSize: 13,
    lineHeight: 1.15,
    scrollback: 2000,
    theme: {
      background: 'rgba(0, 0, 0, 0)',
      foreground: '#1f2733',
      cursor: '#1f2733',
      cursorAccent: '#ffffff',
      selectionBackground: 'rgba(30, 60, 110, 0.25)',
    },
  })

  fit = new FitAddon()

  socket: WebSocket | null = null
  exit: TerminalExitInfo | null = null
  destroyed = false

  private lastContainer?: HTMLDivElement
  private observer?: ResizeObserver
  private readonly windowResizeHandler = (): void => {
    try {
      this.fit.fit()
    } catch {
      // ignore transient layout errors
    }
  }
  private keepalive: number | undefined
  private reconnectTimer: number | undefined
  private firstFrameTimer: number | undefined
  private firstFrameSeen = false
  private backoff = RECONNECT_BASE_MS
  private opened = false

  constructor(session: TerminalSession) {
    this.sessionId = session.id
    this.term.loadAddon(this.fit)
    this.term.onData((data) => this.send(inputFrame(data)))
    this.term.onResize(({ cols, rows }) => {
      if (cols > 0 && rows > 0) {
        this.send(resizeFrame(cols, rows))
      }
    })
  }

  attach(container: HTMLDivElement): void {
    if (this.destroyed || this.exit) return

    this.lastContainer = container
    this.observer?.disconnect()
    this.observer = new ResizeObserver(() => {
      try {
        this.fit.fit()
      } catch {
        // ignore transient layout errors
      }
    })
    this.observer.observe(container)

    window.removeEventListener('resize', this.windowResizeHandler)
    window.addEventListener('resize', this.windowResizeHandler)

    if (this.opened) {
      const element = this.term.element
      if (element && element.parentElement !== container) {
        container.appendChild(element)
      }
      try {
        this.fit.fit()
      } catch {
        // ignore transient layout errors
      }
      this.term.focus()
      return
    }

    this.opened = true
    this.term.open(container)
    try {
      this.fit.fit()
    } catch {
      // ignore transient layout errors
    }
    this.term.focus()

    if (!this.socket) {
      this.openSocket()
    }
  }

  detach(): void {
    this.observer?.disconnect()
    this.observer = undefined
    window.removeEventListener('resize', this.windowResizeHandler)
  }

  applyBackground(color: string): void {
    const dark = color
      ? isDarkBackgroundColor(resolveBackgroundColor(color))
      : document.documentElement.classList.contains('dark')
    this.term.options.theme = {
      ...(this.term.options.theme ?? {}),
      background: 'rgba(0, 0, 0, 0)',
      foreground: dark ? DARK_FOREGROUND : LIGHT_FOREGROUND,
      cursor: dark ? DARK_FOREGROUND : LIGHT_FOREGROUND,
      cursorAccent: dark ? LIGHT_FOREGROUND : '#ffffff',
      selectionBackground: dark
        ? 'rgba(148, 163, 184, 0.35)'
        : 'rgba(30, 60, 110, 0.25)',
    }
  }

  send(frame: Uint8Array<ArrayBuffer>): void {
    const socket = this.socket
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(frame)
    }
  }

  shutdown(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.detach()
    window.clearInterval(this.keepalive)
    window.clearTimeout(this.reconnectTimer)
    window.clearTimeout(this.firstFrameTimer)
    const socket = this.socket
    this.socket = null
    socket?.close(1000, 'closed-by-client')
    this.term.dispose()
  }

  isRunning(): boolean {
    return Boolean(this.socket) && this.socket?.readyState === WebSocket.OPEN
  }

  private openSocket(): void {
    if (this.destroyed || this.exit || this.socket) return

    const socket = terminalWebSocket(this.sessionId)
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('open', this.handleOpen)
    socket.addEventListener('message', this.handleMessage)
    socket.addEventListener('close', this.handleClose)
  }

  private handleOpen = (): void => {
    window.clearTimeout(this.reconnectTimer)
    this.backoff = RECONNECT_BASE_MS
    window.clearInterval(this.keepalive)
    this.firstFrameSeen = false
    window.clearTimeout(this.firstFrameTimer)
    this.firstFrameTimer = window.setTimeout(() => {
      if (!this.firstFrameSeen) {
        const socket = this.socket
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'no-initial-frames')
        }
      }
    }, FIRST_FRAME_TIMEOUT_MS)
    const keepalive = () => {
      const { cols, rows } = this.term
      if (cols > 0 && rows > 0) {
        this.send(resizeFrame(cols, rows))
      }
      this.send(new Uint8Array([FRAME_PING]))
    }
    this.keepalive = window.setInterval(keepalive, PING_INTERVAL_MS)
    this.refitAfterOpen()
  }

  private refitAfterOpen(): void {
    if (this.destroyed || this.exit || !this.lastContainer) return
    requestAnimationFrame(() => {
      if (this.destroyed || this.exit) return
      try {
        this.fit.fit()
      } catch {
        // container not laid out yet
      }
      const { cols, rows } = this.term
      if (cols > 0 && rows > 0) {
        this.send(resizeFrame(cols, rows))
      }
    })
  }

  private handleMessage = (event: MessageEvent): void => {
    const data = event.data as ArrayBuffer
    if (!(data instanceof ArrayBuffer) || data.byteLength < 1) return

    this.firstFrameSeen = true
    window.clearTimeout(this.firstFrameTimer)

    const bytes = new Uint8Array(data)
    const opcode = bytes[0]!
    const payload = bytes.subarray(1)

    switch (opcode) {
      case FRAME_RESET:
        this.term.reset()
        break
      case FRAME_REPLAY:
        this.term.write(payload)
        this.term.scrollToBottom()
        break
      case FRAME_OUTPUT:
        this.term.write(payload)
        break
      case FRAME_PONG:
        break
      case FRAME_META:
        this.handleMeta(payload)
        return
      case FRAME_EXIT:
        this.handleExit(payload)
        return
    }
  }

  private handleMeta(payload: Uint8Array): void {
    let info: TerminalMeta
    try {
      info = JSON.parse(new TextDecoder().decode(payload)) as TerminalMeta
    } catch {
      return
    }
    if (info.command || info.path) {
      this.metaListener?.(info)
    }
  }

  private metaListener: ((info: TerminalMeta) => void) | undefined

  onMeta(listener: (info: TerminalMeta) => void): void {
    this.metaListener = listener
  }

  private handleExit(payload: Uint8Array): void {
    let info: TerminalExitInfo
    try {
      info = JSON.parse(new TextDecoder().decode(payload)) as TerminalExitInfo
    } catch {
      info = { code: 0, message: 'Session ended.', reason: 'exited' }
    }
    this.exit = info
    window.clearInterval(this.keepalive)
    window.clearTimeout(this.reconnectTimer)
    window.clearTimeout(this.firstFrameTimer)
    const socket = this.socket
    this.socket = null
    socket?.close(1000)
    this.exitListener?.(info)
  }

  private exitListener: ((info: TerminalExitInfo) => void) | undefined

  onExit(listener: (info: TerminalExitInfo) => void): void {
    this.exitListener = listener
    if (this.exit) {
      listener(this.exit)
    }
  }

  private handleClose = (): void => {
    window.clearInterval(this.keepalive)
    window.clearTimeout(this.firstFrameTimer)
    if (this.destroyed || this.exit) return

    this.socket = null
    window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket()
    }, this.backoff)
    this.backoff = Math.min(this.backoff * 2, RECONNECT_MAX_MS)
  }
}

const connections = new Map<string, TerminalConnection>()

export function getTerminalConnection(
  session: TerminalSession,
): TerminalConnection {
  let connection = connections.get(session.id)
  if (!connection) {
    connection = new TerminalConnection(session)
    connections.set(session.id, connection)
  }
  return connection
}

export function terminateTerminalConnection(id: string): void {
  const connection = connections.get(id)
  if (connection) {
    connection.shutdown()
    connections.delete(id)
  }
}

export const __clearTerminalConnectionsForTests = (): void => {
  for (const connection of connections.values()) {
    connection.shutdown()
  }
  connections.clear()
}

export const SUBPROTOCOL = TERMINAL_SUBPROTOCOL
