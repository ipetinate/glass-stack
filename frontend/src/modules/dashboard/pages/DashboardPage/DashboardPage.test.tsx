import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { customRender } from '@/test/test-utils'
import { server } from '../../../../../test/mocks/server'

import { DashboardPage } from './DashboardPage'

describe('DashboardHomePage', () => {
  it('renders the dashboard widgets', () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Number.POSITIVE_INFINITY,
        },
      },
    })
    customRender(<DashboardPage />, { queryClient })

    expect(screen.getByText('Storage')).toBeInTheDocument()
    expect(screen.getByText('Applications')).toBeInTheDocument()
    expect(screen.getByText('Input / Output')).toBeInTheDocument()
    expect(screen.getByText('Shortcuts')).toBeInTheDocument()
  })

  it('shows the empty storage state when the server returns null collections', async () => {
    server.use(
      http.get('*/api/v1/storage', () =>
        HttpResponse.json({ volumes: null, devices: null }),
      ),
    )
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
      },
    })

    customRender(<DashboardPage />, { queryClient })

    expect(
      await screen.findByText('Nenhuma partição montada encontrada.'),
    ).toBeInTheDocument()
  })
})
