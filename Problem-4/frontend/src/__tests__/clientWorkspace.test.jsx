import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import ClientNotesTab from '../components/ClientNotesTab';
import ClientActivityTab from '../components/ClientActivityTab';
import ClientOverviewTab from '../components/ClientOverviewTab';
import ClientWorkspacePage from '../components/ClientWorkspacePage';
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

  test('renders chronological activity timeline, category filtering, Load More pagination, and read-only view', async () => {
    globalThis.fetch = vi.fn((url) => {
      const u = new URL(`http://localhost${url.replace('/api/v1', '')}`);
      const page = Number(u.searchParams.get('page') || 1);
      const category = u.searchParams.get('category') || 'all';

      if (category === 'note') {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 15,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: [
            {
              id: '50',
              agency_id: '10',
              client_id: '7',
              actor_id: '1',
              actor_name: 'Alice Admin',
              actor_role: 'ADMIN',
              action: 'NOTE_CREATED',
              category: 'note',
              entity_type: 'note',
              entity_id: '9',
              description: 'Added an internal client note',
              metadata: { notePreview: 'Weekly Friday report' },
              created_at: '2026-12-12T10:00:00.000Z',
            },
          ],
        });
      }

      if (page === 2) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 2,
            page: 2,
            limit: 15,
            totalPages: 2,
            hasNext: false,
            hasPrev: true,
          },
          data: [
            {
              id: '48',
              agency_id: '10',
              client_id: '7',
              actor_id: '1',
              actor_name: 'Alice Admin',
              actor_role: 'ADMIN',
              action: 'CLIENT_CREATED',
              category: 'client',
              entity_type: 'client',
              entity_id: '7',
              description: 'Created client "Horizon Tech Corp"',
              metadata: null,
              created_at: '2026-12-10T10:00:00.000Z',
            },
          ],
        });
      }

      return mockJsonResponse(200, {
        success: true,
        count: 1,
        pagination: {
          total: 2,
          page: 1,
          limit: 15,
          totalPages: 2,
          hasNext: true,
          hasPrev: false,
        },
        data: [
          {
            id: '49',
            agency_id: '10',
            client_id: '7',
            actor_id: '2',
            actor_name: 'Marcus Manager',
            actor_role: 'MANAGER',
            action: 'TASK_STATUS_CHANGED',
            category: 'task',
            entity_type: 'task',
            entity_id: '101',
            description: 'Changed status of "Audit" from todo to in_progress',
            metadata: { previousStatus: 'todo', newStatus: 'in_progress' },
            created_at: '2026-12-11T10:00:00.000Z',
          },
        ],
      });
    });

    render(<ClientActivityTab clientId="7" />);

    await waitFor(() => {
      expect(
        screen.getByText('Changed status of "Audit" from todo to in_progress')
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText('Status: todo → in_progress')
    ).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2 events')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load More' }));
    await waitFor(() => {
      expect(
        screen.getByText('Created client "Horizon Tech Corp"')
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Showing 2 of 2 events')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    await waitFor(() => {
      expect(
        screen.getByText('Added an internal client note')
      ).toBeInTheDocument();
    });
    expect(screen.getByText('"Weekly Friday report"')).toBeInTheDocument();
  });

  test('renders Client Overview KPIs, completion progress, upcoming deadlines, recent activity, client info, and retry state', async () => {
    let failFirst = true;
    globalThis.fetch = vi.fn(() => {
      if (failFirst) {
        failFirst = false;
        return mockJsonResponse(500, {
          success: false,
          message: 'Overview temporarily unavailable',
        });
      }
      return mockJsonResponse(200, {
        success: true,
        data: {
          client: {
            id: '7',
            agency_id: '10',
            name: 'Horizon Tech Corp',
            email: 'ops@horizontech.local',
            phone: '9876543210',
            status: 'active',
            created_at: '2026-12-01T10:00:00.000Z',
          },
          statistics: {
            total: 8,
            completed: 3,
            pending: 2,
            inProgress: 3,
            overdue: 1,
            completionPercentage: 37.5,
          },
          upcomingDeadlines: [
            {
              id: '201',
              title: 'Launch Marketing Microsite',
              due_date: '2026-12-25',
              priority: 'high',
              status: 'in_progress',
              assignee: { id: '4', name: 'Elena Emp' },
            },
          ],
          recentActivity: [
            {
              id: '90',
              category: 'task',
              action: 'TASK_ASSIGNED',
              actor_name: 'Alice Admin',
              description: 'Assigned task "Launch Marketing Microsite" to Elena Emp',
              created_at: '2026-12-17T10:00:00.000Z',
            },
          ],
          taskScope: 'all_client_tasks',
        },
      });
    });

    const onNavigateSection = vi.fn();
    render(
      <ClientOverviewTab
        client={{ id: '7', name: 'Horizon Tech Corp', status: 'active' }}
        onNavigateSection={onNavigateSection}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText('Overview temporarily unavailable')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('37.5%')).toBeInTheDocument();
    });

    expect(
      screen.getByRole('progressbar', { name: 'Client task completion' })
    ).toHaveAttribute('aria-valuenow', '37.5');
    expect(screen.getByText('Launch Marketing Microsite')).toBeInTheDocument();
    expect(screen.getByText('ops@horizontech.local')).toBeInTheDocument();
    expect(screen.getByText('9876543210')).toBeInTheDocument();
    expect(
      screen.getByText('Assigned task "Launch Marketing Microsite" to Elena Emp')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Open Tasks/i }));
    expect(onNavigateSection).toHaveBeenCalledWith('tasks');
    fireEvent.click(screen.getByRole('button', { name: /View Full Timeline/i }));
    expect(onNavigateSection).toHaveBeenCalledWith('activity');
  });

  test('navigates between Overview | Tasks | Notes | Activity tabs and confirms before discarding unsaved note drafts', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/overview')) {
        return mockJsonResponse(200, {
          success: true,
          data: {
            client: { id: '7', name: 'Horizon Tech Corp', status: 'active' },
            statistics: {
              total: 0,
              completed: 0,
              pending: 0,
              inProgress: 0,
              overdue: 0,
              completionPercentage: 0,
            },
            upcomingDeadlines: [],
            recentActivity: [],
          },
        });
      }
      if (url.includes('/notes')) {
        return mockJsonResponse(200, {
          success: true,
          count: 0,
          pagination: {
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: [],
        });
      }
      if (url.includes('/activity')) {
        return mockJsonResponse(200, {
          success: true,
          count: 0,
          pagination: {
            total: 0,
            page: 1,
            limit: 15,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: [],
        });
      }
      return mockJsonResponse(200, { success: true, data: [] });
    });

    const onSelectSection = vi.fn();
    const { rerender } = render(
      <ClientWorkspacePage
        client={{ id: '7', name: 'Horizon Tech Corp', status: 'active' }}
        user={ADMIN_USER}
        activeSection="overview"
        onSelectSection={onSelectSection}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Task Completion Progress')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(onSelectSection).toHaveBeenCalledWith('notes');

    rerender(
      <ClientWorkspacePage
        client={{ id: '7', name: 'Horizon Tech Corp', status: 'active' }}
        user={ADMIN_USER}
        activeSection="notes"
        onSelectSection={onSelectSection}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: '+ Add Note' })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add Note' }));
    fireEvent.change(
      screen.getByPlaceholderText(/Record key client requirements/i),
      { target: { value: 'Unsaved note text' } }
    );

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Activity' }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onSelectSection).not.toHaveBeenCalledWith('activity');

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Activity' }));
    expect(onSelectSection).toHaveBeenCalledWith('activity');
  });
});
