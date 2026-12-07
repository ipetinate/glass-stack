import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'

import { renderWithRouter } from '@/test/renderWithRouter'
import { server } from '../../../../../test/mocks/server'
import { FileManagerPage } from './FileManagerPage'

const file = {
  name: 'notes.txt',
  path: '/home/notes.txt',
  kind: 'file',
  size: 1200,
  modifiedAt: '2026-10-21T10:00:00Z',
  mode: '-rw-r--r--',
  mimeType: 'text/plain',
}

function renderPage() {
  return renderWithRouter(
    <Routes>
      <Route path="/file-manager" element={<FileManagerPage />} />
    </Routes>,
    { route: '/file-manager' },
  )
}

describe('FileManagerPage', () => {
  beforeEach(() => {
    server.use(
      http.get('/api/v1/files/preferences', () =>
        HttpResponse.json({
          configured: false,
          settings: {
            showHidden: false,
            foldersFirst: true,
            sortOrder: 'name-asc',
          },
          sidebar: [],
        }),
      ),
      http.put(
        '/api/v1/files/preferences',
        () => new HttpResponse(null, { status: 204 }),
      ),
    )
  })

  it('shows real directory metadata and opens details on the first click', async () => {
    server.use(
      http.get('/api/v1/files/locations', () =>
        HttpResponse.json({
          locations: [
            { name: 'Root', path: '/', kind: 'root' },
            { name: 'Home', path: '/home', kind: 'home' },
          ],
        }),
      ),
      http.get('/api/v1/files', ({ request }) =>
        HttpResponse.json({
          path: new URL(request.url).searchParams.get('path'),
          entries: [file],
        }),
      ),
      http.get('/api/v1/files/content', () =>
        HttpResponse.text('Real file content'),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    const item = await screen.findByRole('button', { name: 'notes.txt' })
    await user.click(screen.getByRole('button', { name: 'Copy path' }))
    expect(await navigator.clipboard.readText()).toBe('/home')
    expect(
      screen.getByRole('button', { name: 'Path copied' }),
    ).toBeInTheDocument()

    await user.click(item)

    const details = screen.getByRole('complementary', { name: 'File details' })
    await user.click(within(details).getByRole('button', { name: 'Copy path' }))
    expect(await navigator.clipboard.readText()).toBe('/home/notes.txt')
    expect(
      within(details).getByRole('button', { name: 'Path copied' }),
    ).toBeInTheDocument()
    expect(within(details).getByText('text/plain')).toBeInTheDocument()
    expect(within(details).getByText('1.2 KB')).toBeInTheDocument()
    expect(within(details).getByText('/home/notes.txt')).toBeInTheDocument()
    expect(
      await within(details).findByText('Real file content'),
    ).toBeInTheDocument()
  })

  it('shows copy progress globally and below the destination placeholder', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const encoder = new TextEncoder()
    const transfers: unknown[] = []
    server.use(
      http.get('/api/v1/files/locations', () =>
        HttpResponse.json({
          locations: [
            { name: 'Root', path: '/', kind: 'root' },
            { name: 'Home', path: '/home', kind: 'home' },
            { name: 'Documents', path: '/documents', kind: 'documents' },
          ],
        }),
      ),
      http.get('/api/v1/files', ({ request }) =>
        HttpResponse.json({
          path: new URL(request.url).searchParams.get('path'),
          entries:
            new URL(request.url).searchParams.get('path') === '/home'
              ? [file]
              : [],
        }),
      ),
      http.post('/api/v1/files/transfer', async ({ request }) => {
        transfers.push(await request.json())
        return new HttpResponse(new ReadableStream<Uint8Array>({
          start(controller) {
            stream = controller
            stream.enqueue(encoder.encode('{"bytes":300,"total":1200}\n'))
          },
        }), { headers: { 'Content-Type': 'application/x-ndjson' } })
      }),
    )
    const user = userEvent.setup()
    renderPage()
    const files = await screen.findByRole('list', { name: 'Files' })
    fireEvent.contextMenu(
      within(files).getByRole('button', { name: 'notes.txt' }),
    )
    await user.click(screen.getByRole('menuitem', { name: 'Copy' }))
    await user.click(screen.getByRole('button', { name: 'Documents' }))
    fireEvent.contextMenu(
      screen.getByRole('navigation', { name: 'Breadcrumb' }),
    )
    await user.click(screen.getByRole('menuitem', { name: 'Paste' }))

    const overall = await screen.findByRole('progressbar', { name: 'Overall copy progress' })
    const placeholder = screen.getByRole('progressbar', { name: 'Copying notes.txt' })
    await waitFor(() => expect(overall).toHaveAttribute('value', '0.25'))
    expect(placeholder).toHaveAttribute('value', '0.25')
    stream.enqueue(encoder.encode('{"done":true}\n'))
    stream.close()
    await waitFor(() => expect(overall).not.toBeInTheDocument())

    expect(transfers).toEqual([
      {
        source: '/home/notes.txt',
        destination: '/documents/notes.txt',
        mode: 'copy',
      },
    ])
  })

  it('navigates back and forward through folders and selected files', async () => {
    const folder = {
      name: 'Folder',
      path: '/home/Folder',
      kind: 'directory',
      size: 0,
      modifiedAt: '2026-10-21T10:00:00Z',
      mode: 'drwxr-xr-x',
    }
    server.use(
      http.get('/api/v1/files/locations', () =>
        HttpResponse.json({
          locations: [{ name: 'Home', path: '/home', kind: 'home' }],
        }),
      ),
      http.get('/api/v1/files', ({ request }) => {
        const path = new URL(request.url).searchParams.get('path')
        return HttpResponse.json({
          path,
          entries: path === '/home' ? [file, folder] : [],
        })
      }),
      http.get('/api/v1/files/size', () =>
        HttpResponse.json({ bytes: 0, files: 0, folders: 0, partial: false }),
      ),
      http.get('/api/v1/files/content', () =>
        HttpResponse.text('Real file content'),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'notes.txt' }))
    expect(
      screen.getByRole('complementary', { name: 'File details' }),
    ).toHaveTextContent('/home/notes.txt')

    await user.dblClick(screen.getByRole('button', { name: 'Folder' }))
    expect(await screen.findByText('This folder is empty.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go forward' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Go back' }))
    expect(
      await screen.findByRole('button', { name: 'Folder' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('complementary', { name: 'File details' }),
    ).toHaveTextContent('/home/Folder')

    await user.click(screen.getByRole('button', { name: 'Go back' }))
    expect(
      screen.getByRole('complementary', { name: 'File details' }),
    ).toHaveTextContent('/home/notes.txt')

    await user.click(screen.getByRole('button', { name: 'Go forward' }))
    expect(
      screen.getByRole('complementary', { name: 'File details' }),
    ).toHaveTextContent('/home/Folder')
  })

  it('adds, orders, and hides real folders in the sidebar library', async () => {
    const savedPreferences: unknown[] = []
    const folder = {
      name: 'Projects',
      path: '/home/Projects',
      kind: 'directory',
      size: 0,
      modifiedAt: '2026-10-21T10:00:00Z',
      mode: 'drwxr-xr-x',
    }
    server.use(
      http.get('/api/v1/files/locations', () =>
        HttpResponse.json({
          locations: [
            { name: 'Root', path: '/', kind: 'root' },
            { name: 'Home', path: '/home', kind: 'home' },
          ],
        }),
      ),
      http.get('/api/v1/files', ({ request }) => {
        const path = new URL(request.url).searchParams.get('path')
        return HttpResponse.json({
          path,
          entries: path === '/home' ? [folder] : [],
        })
      }),
      http.put('/api/v1/files/preferences', async ({ request }) => {
        savedPreferences.push(await request.json())
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('button', { name: 'Projects' })
    await user.click(screen.getByRole('button', { name: 'Edit library' }))
    await user.click(screen.getByRole('button', { name: 'Add folder' }))
    const picker = screen.getByRole('dialog', { name: 'Add folder to library' })
    await user.click(
      await within(picker).findByRole('button', { name: 'Projects' }),
    )
    await user.click(
      within(picker).getByRole('button', { name: 'Use Favorite icon' }),
    )
    await user.click(
      within(picker).getByRole('button', { name: 'Add this folder' }),
    )

    const visible = screen.getByRole('navigation', { name: 'Visible folders' })
    expect(
      within(visible).getByRole('button', { name: 'Projects' }),
    ).toBeInTheDocument()

    fireEvent.drop(within(visible).getByRole('button', { name: 'Home' }), {
      clientY: 0,
      dataTransfer: {
        getData: () =>
          JSON.stringify({ path: '/home/Projects', name: 'Projects' }),
      },
    })
    expect(
      within(visible)
        .getAllByRole('button', { name: /^(Root|Home|Projects)$/ })
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['Root', 'Projects', 'Home'])
    const hidden = screen.getByRole('group', { name: 'Hidden folders' })
    fireEvent.drop(hidden, {
      dataTransfer: {
        getData: () => JSON.stringify({ path: '/', name: 'Root' }),
      },
    })
    fireEvent.drop(hidden, {
      dataTransfer: {
        getData: () =>
          JSON.stringify({ path: '/home/Projects', name: 'Projects' }),
      },
    })
    expect(
      within(visible).queryByRole('button', { name: 'Projects' }),
    ).not.toBeInTheDocument()
    expect(
      within(hidden)
        .getAllByRole('button', { name: /^(Root|Projects)$/ })
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['Root', 'Projects'])
    await waitFor(() =>
      expect(savedPreferences).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            sidebar: expect.arrayContaining([
              expect.objectContaining({
                path: '/home/Projects',
                icon: 'star',
                visible: false,
              }),
            ]),
          }),
        ]),
      ),
    )
  })
})
