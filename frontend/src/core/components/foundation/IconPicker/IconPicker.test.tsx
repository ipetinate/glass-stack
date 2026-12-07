import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { IconName } from '@/core/types'
import { customRender } from '@/test/test-utils'

import { IconPicker } from './IconPicker'

function renderPicker(value: IconName | '' | undefined = 'SquareTerminal') {
  const onChange = vi.fn()
  customRender(<IconPicker value={value} onChange={onChange} />)
  return { onChange }
}

describe('IconPicker', () => {
  it('renders icons from the default category', () => {
    renderPicker()

    expect(
      screen.getByRole('option', { name: 'SquareTerminal' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Terminal' })).toBeInTheDocument()
  })

  it('marks the selected icon as selected', () => {
    renderPicker('Terminal')

    expect(
      screen.getByRole('option', { name: 'Terminal' }),
    ).toHaveAttribute('aria-selected', 'true')
    expect(
      screen.getByRole('option', { name: 'SquareTerminal' }),
    ).toHaveAttribute('aria-selected', 'false')
  })

  it('switches category and shows its curated icons', () => {
    const { onChange } = renderPicker()

    fireEvent.click(screen.getByRole('button', { name: 'Edição' }))

    expect(screen.getByRole('option', { name: 'Pencil' })).toBeInTheDocument()
    expect(
      screen.queryByRole('option', { name: 'SquareTerminal' }),
    ).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('reports a selection through onChange', () => {
    const { onChange } = renderPicker()

    fireEvent.click(screen.getByRole('option', { name: 'Terminal' }))

    expect(onChange).toHaveBeenCalledWith('Terminal')
  })

  it('clears the selection with the "no icon" cell', () => {
    const { onChange } = renderPicker()

    fireEvent.click(screen.getByRole('option', { name: 'Sem ícone' }))

    expect(onChange).toHaveBeenCalledWith('')
  })

  it('searches across all icons and shows a matching one', () => {
    const { onChange } = renderPicker()

    fireEvent.change(screen.getByPlaceholderText('Buscar ícone...'), {
      target: { value: 'ghost' },
    })

    const ghost = screen.getByRole('option', { name: 'Ghost' })
    expect(ghost).toBeInTheDocument()
    fireEvent.click(ghost)
    expect(onChange).toHaveBeenCalledWith('Ghost')
  })
})