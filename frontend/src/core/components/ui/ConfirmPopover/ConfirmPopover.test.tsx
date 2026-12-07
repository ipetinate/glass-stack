import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmPopover } from './ConfirmPopover'

describe('ConfirmPopover', () => {
  it('renders the title, optional description and both actions', () => {
    render(
      <ConfirmPopover
        open
        onOpenChange={vi.fn()}
        title="Close tab?"
        description="Unsaved changes will be lost."
        onConfirm={vi.fn()}
      >
        <button type="button">Trigger</button>
      </ConfirmPopover>,
    )

    expect(screen.getByText('Close tab?')).toBeInTheDocument()
    expect(
      screen.getByText('Unsaved changes will be lost.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
  })

  it('cancels without running the action', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()

    render(
      <ConfirmPopover
        open
        onOpenChange={onOpenChange}
        title="Close tab?"
        onConfirm={onConfirm}
      >
        <button type="button">Trigger</button>
      </ConfirmPopover>,
    )

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('runs the action when confirmed', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()

    render(
      <ConfirmPopover
        open
        onOpenChange={onOpenChange}
        title="Close tab?"
        onConfirm={onConfirm}
      >
        <button type="button">Trigger</button>
      </ConfirmPopover>,
    )

    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not require a trigger to render when anchored', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)

    render(
      <ConfirmPopover
        open
        onOpenChange={vi.fn()}
        anchor={anchor}
        title="Close tab?"
        onConfirm={vi.fn()}
      />,
    )

    expect(screen.getByText('Close tab?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()

    anchor.remove()
  })
})