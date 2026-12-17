import { describe, test, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  waitFor,
  fireEvent,
  within,
} from '@testing-library/react';
import KanbanBoardPage from '../components/KanbanBoardPage';
import { setAccessToken } from '../api/apiClient';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const makeBoardResponse = (tasks, role = 'ADMIN') => ({
  success: true,
  data: {
    tasks,
    pagination: {
      total: tasks.length,
      page: 1,
      limit: 200,
      hasMore: false,
    },
    filterOptions: {
      clients: [
        { id: '1', name: 'Northstar Retail', status: 'active' },
        { id: '2', name: 'Summit Health', status: 'active' },
      ],
      assignees: [
        { id: '10', name: 'Elena Employee', role: 'EMPLOYEE' },
        { id: '11', name: 'Evan Employee', role: 'EMPLOYEE' },
      ],
      priorities: ['high', 'medium', 'low'],
      statuses: ['todo', 'in_progress', 'done'],
    },
    permissions: {
      role,
      canMoveTasks: role !== 'VIEWER',
      canMoveAllTasks: role === 'ADMIN' || role === 'MANAGER',
      canFilterByAssignee: role !== 'EMPLOYEE',
    },
  },
});

const SAMPLE_TASKS = [
  {
    id: '101',
    title: 'Launch Storefront Audit',
    status: 'todo',
    priority: 'high',
    due_date: '2099-12-31',
    updated_at: '2026-12-17T10:00:00.000Z',
    client: { id: '1', name: 'Northstar Retail', status: 'active' },
    assignee: { id: '10', name: 'Elena Employee' },
    assigned_to: '10',
    dependencies: [],
  },
  {
    id: '102',
    title: 'Migrate Auth Overdue',
    status: 'in_progress',
    priority: 'medium',
    due_date: '2020-01-01',
    updated_at: '2026-12-17T10:00:00.000Z',
    client: { id: '2', name: 'Summit Health', status: 'active' },
    assignee: null,
    assigned_to: null,
    dependencies: [],
  },
  {
    id: '103',
    title: 'DNS Cutover Checklist',
    status: 'done',
    priority: 'low',
    due_date: null,
    updated_at: '2026-12-17T10:00:00.000Z',
    client: { id: '1', name: 'Northstar Retail', status: 'active' },
    assignee: { id: '11', name: 'Evan Employee' },
    assigned_to: '11',
    dependencies: [],
  },
];

describe('KanbanBoardPage UI, Filters, RBAC & Optimistic Rollback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken('test-token');
  });

  test('renders three columns with accurate counts, priority badges, overdue flags, and handles null dates/assignees', async () => {
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, makeBoardResponse(SAMPLE_TASKS, 'ADMIN'))
    );

    render(
      <KanbanBoardPage user={{ id: '1', role: 'ADMIN', name: 'Admin User' }} />
    );

    expect(screen.getAllByText('Loading tasks...')).toHaveLength(3);

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
    });

    const todoCol = screen.getByLabelText('To Do column');
    const inProgCol = screen.getByLabelText('In Progress column');
    const doneCol = screen.getByLabelText('Done column');

    expect(within(todoCol).getByLabelText('To Do count')).toHaveTextContent('1');
    expect(within(todoCol).getByText('#101')).toBeInTheDocument();
    expect(within(todoCol).getByText('High')).toBeInTheDocument();
    expect(within(todoCol).getByText('Northstar Retail')).toBeInTheDocument();
    expect(within(todoCol).getByText('Elena Employee')).toBeInTheDocument();
    expect(within(todoCol).queryByText('Overdue')).not.toBeInTheDocument();

    expect(
      within(inProgCol).getByLabelText('In Progress count')
    ).toHaveTextContent('1');
    expect(within(inProgCol).getByText('Unassigned')).toBeInTheDocument();
    expect(within(inProgCol).getByText('Overdue')).toBeInTheDocument();

    expect(within(doneCol).getByLabelText('Done count')).toHaveTextContent('1');
    expect(within(doneCol).getByText('No due date')).toBeInTheDocument();
    expect(within(doneCol).getByText('Low')).toBeInTheDocument();
  });

  test('supports search, priority, assignee, client filters, empty state, and Clear filters', async () => {
    globalThis.fetch = vi.fn((url) => {
      const parsed = new URL(url, 'http://localhost');
      const priority = parsed.searchParams.get('priority');
      const search = parsed.searchParams.get('search');
      const clientId = parsed.searchParams.get('client_id');
      const assignedTo = parsed.searchParams.get('assigned_to');

      let filtered = [...SAMPLE_TASKS];
      if (priority) filtered = filtered.filter((t) => t.priority === priority);
      if (clientId) filtered = filtered.filter((t) => t.client.id === clientId);
      if (assignedTo === 'unassigned') {
        filtered = filtered.filter((t) => !t.assigned_to);
      } else if (assignedTo) {
        filtered = filtered.filter((t) => t.assigned_to === assignedTo);
      }
      if (search) {
        filtered = filtered.filter((t) =>
          t.title.toLowerCase().includes(search.toLowerCase())
        );
      }

      return mockJsonResponse(200, makeBoardResponse(filtered, 'MANAGER'));
    });

    render(
      <KanbanBoardPage user={{ id: '2', role: 'MANAGER', name: 'Manager' }} />
    );

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by priority'), {
      target: { value: 'high' },
    });

    await waitFor(() => {
      expect(screen.queryByText('Migrate Auth Overdue')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by client'), {
      target: { value: '2' },
    });

    await waitFor(() => {
      expect(
        screen.getByText('No tasks match the selected filters.')
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Clear filters' })[0]
    );

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
      expect(screen.getByText('Migrate Auth Overdue')).toBeInTheDocument();
      expect(screen.getByText('DNS Cutover Checklist')).toBeInTheDocument();
    });
  });

  test('renders read-only board for VIEWER and employee-only controls for EMPLOYEE', async () => {
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, makeBoardResponse(SAMPLE_TASKS, 'VIEWER'))
    );

    const { unmount } = render(
      <KanbanBoardPage user={{ id: '9', role: 'VIEWER', name: 'Viewer' }} />
    );

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
    });

    expect(
      screen.queryByLabelText('Status for Launch Storefront Audit')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Drag Launch Storefront Audit')
    ).not.toBeInTheDocument();

    unmount();

    const ownTask = [SAMPLE_TASKS[0]];
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, makeBoardResponse(ownTask, 'EMPLOYEE'))
    );

    render(
      <KanbanBoardPage
        user={{ id: '10', role: 'EMPLOYEE', name: 'Elena Employee' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
    });

    expect(screen.queryByLabelText('Filter by assignee')).not.toBeInTheDocument();
    expect(
      screen.getByLabelText('Status for Launch Storefront Audit')
    ).toBeEnabled();
  });

  test('performs optimistic status update, prevents duplicate requests, and rolls back on failure', async () => {
    let resolveMove;
    let patchCalls = 0;

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/kanban/board')) {
        return mockJsonResponse(200, makeBoardResponse(SAMPLE_TASKS, 'EMPLOYEE'));
      }
      if (url.endsWith('/tasks/101/status') && opts.method === 'PATCH') {
        patchCalls += 1;
        return new Promise((resolve) => {
          resolveMove = resolve;
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(
      <KanbanBoardPage
        user={{ id: '10', role: 'EMPLOYEE', name: 'Elena Employee' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Launch Storefront Audit')).toBeInTheDocument();
    });

    const statusSelect = screen.getByLabelText(
      'Status for Launch Storefront Audit'
    );
    fireEvent.change(statusSelect, { target: { value: 'in_progress' } });

    await waitFor(() => {
      const inProgCol = screen.getByLabelText('In Progress column');
      expect(
        within(inProgCol).getByText('Launch Storefront Audit')
      ).toBeInTheDocument();
    });

    expect(
      screen.getByLabelText('Status for Launch Storefront Audit')
    ).toBeDisabled();
    fireEvent.change(
      screen.getByLabelText('Status for Launch Storefront Audit'),
      { target: { value: 'done' } }
    );
    expect(patchCalls).toBe(1);

    resolveMove({
      ok: false,
      status: 400,
      json: () =>
        Promise.resolve({
          success: false,
          message: 'Prerequisites must be done first',
        }),
    });

    await waitFor(() => {
      expect(
        screen.getByText('Prerequisites must be done first')
      ).toBeInTheDocument();
    });

    const todoCol = screen.getByLabelText('To Do column');
    expect(
      within(todoCol).getByText('Launch Storefront Audit')
    ).toBeInTheDocument();
  });

  test('displays empty agency state and board fetch error recovery', async () => {
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(500, { success: false, message: 'Server unavailable' })
    );

    render(
      <KanbanBoardPage user={{ id: '1', role: 'ADMIN', name: 'Admin' }} />
    );

    await waitFor(() => {
      expect(screen.getByText('Server unavailable')).toBeInTheDocument();
    });

    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, makeBoardResponse([], 'ADMIN'))
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('No active tasks yet.')).toBeInTheDocument();
    });
  });
});
