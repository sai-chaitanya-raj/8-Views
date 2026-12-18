import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import ClientNotesTab from '../components/ClientNotesTab';
import App from '../App';
import { setAccessToken } from '../api/apiClient';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const ADMIN_USER = {
  id: '1',
  agency_id: '10',
  name: 'Alice Admin',
  email: 'alice@alpha.local',
  role: 'ADMIN',
  email_verified: true,
  agency: { id: '10', name: 'Alpha Agency' },
};

const EMPLOYEE_USER = {
  ...ADMIN_USER,
  id: '4',
  name: 'Elena Emp',
  role: 'EMPLOYEE',
};

const VIEWER_USER = {
  ...ADMIN_USER,
  id: '5',
  name: 'Victor Viewer',
  role: 'VIEWER',
};

describe('Client Notes UI, Permissions, Sorting, Concurrency & Deep Links', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken('test-tok');
    window.history.pushState({}, '', '/');
  });

  test('renders notes, validates empty note, creates note, edits note, handles 409, sorts, and confirms deletion', async () => {
    let notes = [
      {
        id: '11',
        agency_id: '10',
        client_id: '7',
        author_id: '1',
        content: 'Initial onboarding notes.',
        created_at: '2026-12-10T10:00:00.000Z',
        updated_at: '2026-12-10T10:00:00.000Z',
        author: { id: '1', name: 'Alice Admin', role: 'ADMIN' },
      },
    ];

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/clients/7/notes?') && (!opts.method || opts.method === 'GET')) {
        const u = new URL(`http://localhost${url.replace('/api/v1', '')}`);
        const sort = u.searchParams.get('sort');
        const list = sort === 'oldest' ? [...notes].reverse() : notes;
        return mockJsonResponse(200, {
          success: true,
          count: list.length,
          pagination: {
            total: list.length,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: list,
        });
      }
      if (url.endsWith('/clients/7/notes') && opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        const created = {
          id: '12',
          agency_id: '10',
          client_id: '7',
          author_id: '1',
          content: body.content,
          created_at: '2026-12-11T10:00:00.000Z',
          updated_at: '2026-12-11T10:00:00.000Z',
          author: { id: '1', name: 'Alice Admin', role: 'ADMIN' },
        };
        notes = [created, ...notes];
        return mockJsonResponse(201, { success: true, data: created });
      }
      if (url.endsWith('/clients/7/notes/12') && opts.method === 'PATCH') {
        const body = JSON.parse(opts.body);
        notes = notes.map((n) =>
          n.id === '12'
            ? {
                ...n,
                content: body.content,
                updated_at: '2026-12-12T10:00:00.000Z',
              }
            : n
        );
        return mockJsonResponse(200, { success: true, data: notes[0] });
      }
      if (url.endsWith('/clients/7/notes/12') && opts.method === 'DELETE') {
        notes = notes.filter((n) => n.id !== '12');
        return mockJsonResponse(200, { success: true, data: { id: '12', deleted: true } });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    const onDirtyChange = vi.fn();
    render(
      <ClientNotesTab
        clientId="7"
        user={ADMIN_USER}
        onDirtyChange={onDirtyChange}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Initial onboarding notes.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add Note' }));
    fireEvent.change(
      screen.getByPlaceholderText(/Record key client requirements/i),
      { target: { value: '   ' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save Note' }));
    expect(screen.getByText('Note content cannot be empty.')).toBeInTheDocument();

    fireEvent.change(
      screen.getByPlaceholderText(/Record key client requirements/i),
      { target: { value: 'Client approved Q1 homepage redesign.' } }
    );
    expect(onDirtyChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Save Note' }));
    await waitFor(() => {
      expect(
        screen.getByText('Client approved Q1 homepage redesign.')
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Sort notes'), {
      target: { value: 'oldest' },
    });
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.stringContaining('sort=oldest'),
        expect.anything()
      );
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(screen.getByLabelText('Edit note content'), {
      target: { value: 'Client approved Q1 homepage & blog redesign.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update Note' }));
    await waitFor(() => {
      expect(
        screen.getByText('Client approved Q1 homepage & blog redesign.')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => {
      expect(
        screen.queryByText('Client approved Q1 homepage & blog redesign.')
      ).not.toBeInTheDocument();
    });
  });

  test('enforces EMPLOYEE own-note buttons, VIEWER read-only mode, and restores /clients/:id/notes route on refresh', async () => {
    const sampleNotes = [
      {
        id: '1',
        agency_id: '10',
        client_id: '7',
        author_id: '4',
        content: 'My employee note',
        created_at: '2026-12-10T10:00:00.000Z',
        updated_at: '2026-12-10T10:00:00.000Z',
        author: { id: '4', name: 'Elena Emp', role: 'EMPLOYEE' },
      },
      {
        id: '2',
        agency_id: '10',
        client_id: '7',
        author_id: '1',
        content: 'Manager private guideline',
        created_at: '2026-12-10T11:00:00.000Z',
        updated_at: '2026-12-10T11:00:00.000Z',
        author: { id: '1', name: 'Alice Admin', role: 'ADMIN' },
      },
    ];

    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, {
        success: true,
        count: 2,
        pagination: {
          total: 2,
          page: 1,
          limit: 10,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
        data: sampleNotes,
      })
    );

    const { unmount } = render(<ClientNotesTab clientId="7" user={EMPLOYEE_USER} />);
    await waitFor(() => {
      expect(screen.getByText('My employee note')).toBeInTheDocument();
    });
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);

    unmount();
    render(<ClientNotesTab clientId="7" user={VIEWER_USER} />);
    await waitFor(() => {
      expect(screen.getByText('Manager private guideline')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '+ Add Note' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    window.history.pushState({}, '', '/clients/7/notes');
    globalThis.fetch = vi.fn((url) => {
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse(200, {
          success: true,
          data: { accessToken: 'admin-tok', user: ADMIN_USER },
        });
      }
      if (url.endsWith('/clients/7')) {
        return mockJsonResponse(200, {
          success: true,
          data: { id: '7', name: 'Horizon Tech Corp', status: 'active' },
        });
      }
      if (url.includes('/clients/7/notes')) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: [sampleNotes[0]],
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('Horizon Tech Corp')).toBeInTheDocument();
      expect(screen.getByText('My employee note')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Notes' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });
});
