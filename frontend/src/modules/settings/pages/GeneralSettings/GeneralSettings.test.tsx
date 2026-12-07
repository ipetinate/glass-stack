import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { GeneralSettings } from './GeneralSettings'

describe('GeneralSettings', () => {
  it('applies the selected language to the document', () => {
    render(<GeneralSettings />)
    const selector = screen.getByRole('combobox', { name: 'Language' })
    fireEvent.change(selector, { target: { value: 'pt-BR' } })
    expect(document.documentElement.lang).toBe('pt-BR')
    fireEvent.change(selector, { target: { value: 'en-US' } })
  })

  it('renders the language settings section', () => {
    render(<GeneralSettings />)

    expect(
      screen.getByRole('heading', { name: 'Language' }),
    ).toBeInTheDocument()
  })
})
