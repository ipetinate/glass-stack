export type TerminalBackgroundPreset = {
  id: string
  label: string
  value: string
}

function rgb(r: number, g: number, b: number, a: number): string {
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

export const TERMINAL_BACKGROUND_PRESETS: TerminalBackgroundPreset[] = [
  { id: '', label: 'Transparent', value: 'transparent' },
  { id: 'gray-white', label: 'White', value: rgb(255, 255, 255, 0.9) },
  { id: 'gray-light', label: 'Light gray', value: rgb(216, 222, 232, 0.85) },
  { id: 'gray-mid', label: 'Medium gray', value: rgb(130, 140, 152, 0.82) },
  { id: 'gray-dark', label: 'Dark gray', value: rgb(58, 66, 76, 0.82) },
  { id: 'gray-black', label: 'Black', value: rgb(12, 14, 18, 0.88) },
  { id: 'cyan', label: 'Cyan', value: rgb(34, 211, 238, 0.45) },
  { id: 'blue', label: 'Blue', value: rgb(96, 165, 250, 0.45) },
  { id: 'green', label: 'Green', value: rgb(52, 211, 153, 0.45) },
  { id: 'amber', label: 'Amber', value: rgb(251, 191, 36, 0.42) },
  { id: 'rose', label: 'Rose', value: rgb(251, 113, 133, 0.45) },
  { id: 'purple', label: 'Purple', value: rgb(192, 132, 252, 0.45) },
]

export function resolveBackgroundColor(id: string | undefined): string {
  if (!id) return 'transparent'
  return TERMINAL_BACKGROUND_PRESETS.find((preset) => preset.id === id)?.value ?? id
}

export function isDarkBackgroundColor(color: string): boolean {
  if (!color || color === 'transparent') return false
  const match = color.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i,
  )
  if (!match) return false
  const red = Number(match[1])
  const green = Number(match[2])
  const blue = Number(match[3])
  const alpha = match[4] === undefined ? 1 : Number(match[4])
  if (alpha < 0.35) return false
  const luminance = (red * 0.299 + green * 0.587 + blue * 0.114) / 255
  return luminance < 0.5
}