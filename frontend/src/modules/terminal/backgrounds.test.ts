import { describe, expect, it } from 'vitest'

import {
  isDarkBackgroundColor,
  resolveBackgroundColor,
} from './backgrounds'

describe('backgrounds', () => {
  it('resolves a preset id to its css color', () => {
    expect(resolveBackgroundColor('gray-black')).toBe('rgba(12, 14, 18, 0.88)')
    expect(resolveBackgroundColor('cyan')).toBe('rgba(34, 211, 238, 0.45)')
  })

  it('falls back to transparent when empty or unknown', () => {
    expect(resolveBackgroundColor('')).toBe('transparent')
    expect(resolveBackgroundColor(undefined)).toBe('transparent')
    expect(resolveBackgroundColor('not-a-preset')).toBe('not-a-preset')
  })

  it('flags dark backgrounds and translucent light ones', () => {
    expect(isDarkBackgroundColor('rgba(12, 14, 18, 0.88)')).toBe(true)
    expect(isDarkBackgroundColor('rgba(58, 66, 76, 0.82)')).toBe(true)
    expect(isDarkBackgroundColor('rgba(255, 255, 255, 0.9)')).toBe(false)
    expect(isDarkBackgroundColor('rgba(34, 211, 238, 0.45)')).toBe(false)
  })

  it('ignores transparent or unrecognized colors', () => {
    expect(isDarkBackgroundColor('')).toBe(false)
    expect(isDarkBackgroundColor('transparent')).toBe(false)
    expect(isDarkBackgroundColor('red')).toBe(false)
  })
})