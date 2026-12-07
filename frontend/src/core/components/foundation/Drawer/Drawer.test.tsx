import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

import { customRender } from '@/test/test-utils'

import {
  Drawer,
  DrawerBody,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from './Drawer'

function DrawerHarness() {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerHeader>
          <DrawerTitle>Título do drawer</DrawerTitle>
          <DrawerDescription>Descrição</DrawerDescription>
        </DrawerHeader>
        <DrawerBody>
          <p>Conteúdo do drawer</p>
        </DrawerBody>
      </Drawer>
    </div>
  )
}

describe('Drawer', () => {
  it('renders its content while open', () => {
    customRender(<DrawerHarness />)

    expect(screen.queryByText('Conteúdo do drawer')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))

    expect(screen.getByText('Título do drawer')).toBeInTheDocument()
    expect(screen.getByText('Descrição')).toBeInTheDocument()
    expect(screen.getByText('Conteúdo do drawer')).toBeInTheDocument()
  })

  it('closes via its header close button', () => {
    customRender(<DrawerHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(screen.getByText('Conteúdo do drawer')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))

    expect(screen.queryByText('Conteúdo do drawer')).not.toBeInTheDocument()
  })
})