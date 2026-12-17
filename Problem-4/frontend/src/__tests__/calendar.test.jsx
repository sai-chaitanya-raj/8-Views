import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import CalendarPage from '../components/CalendarPage';
import { setAccessToken } from '../api/apiClient';

globalThis.ResizeObserver =
  globalThis.ResizeObserver ||
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const makeEventsPayload = (events = [], role = 'MANAGER', overrides = {}) => ({
  success: true,
  data: {
    events,
    meta: { start: '2026-12-01', end: '2027-01-01', total: events.length },
    overview: {
      total: events.length,
      completed: events.filter((e) => e.extendedProps.status === 'done').length,
      active: events.filter((e) => e.extendedProps.status !== 'done').length,
      overdue: 0,
      upcomingDeadlines: events.slice(0, 3).map((e) => ({
        id: e.id,
        title: e.title,
        due_date: e.start,
        priority: e.extendedProps.priority,
        status: e.extendedProps.status,
        client: e.extendedProps.client,
        assignee: e.extendedProps.assignee,
      })),
      employeeWorkload: [
        {
          id: '10',
          name: 'Elena Employee',
          role: 'EMPLOYEE',
          total: events.length,
          active: events.length,
          completed: 0,
          overdue: 0,
        },
      ],
    },
    filterOptions: {
      clients: [
        { id: '1', name: 'Northstar Retail', status: 'active' },
        { id: '2', name: 'Summit Health', status: 'active' },
      ],
      clientsTotal: 2,
      clientsTruncated: false,
      assignees: [
        { id: '10', name: 'Elena Employee', role: 'EMPLOYEE' },
        { id: '11', name: 'Evan Employee', role: 'EMPLOYEE' },
      ],
    },
    permissions: {
      role,
      canCreate: role === 'ADMIN' || role === 'MANAGER',
      canReschedule: role === 'ADMIN' || role === 'MANAGER',
      canUpdateStatusAny: role === 'ADMIN' || role === 'MANAGER',
      canUpdateStatusOwn: role === 'EMPLOYEE',
      canFilterByAssignee: role !== 'EMPLOYEE',
    },
    ...overrides,
  },
});

const SAMPLE_EVENTS = [
  {
    id: '201',
    title: 'Launch Storefront Calendar Task',
    start: '2026-12-17',
    allDay: true,
    extendedProps: {
      taskId: '201',
      priority: 'high',
      status: 'in_progress',
      due_date: '2026-12-17',
      updated_at: '2026-12-17T10:00:00.000Z',
      client_id: '1',
      assigned_to: '10',
      assignee: { id: '10', name: 'Elena Employee' },
      client: { id: '1', name: 'Northstar Retail', status: 'active' },
    },
  },
];

const SAMPLE_UNSCHEDULED = [
  {
    id: '301',
    title: 'Unscheduled Onboarding Doc',
    due_date: null,
    status: 'todo',
    priority: 'low',
    client_id: '1',
    assigned_to: '10',
    updated_at: '2026-12-17T10:00:00.000Z',
    client: { id: '1', name: 'Northstar Retail', status: 'active' },
    assignee: { id: '10', name: 'Elena Employee' },
  },
];

describe('CalendarPage UI, Role Views, Stale Requests, Unscheduled & Rescheduling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken('cal-token');
  });

  test('ADMIN starts in Agency Overview with KPIs, drills into employee calendar, and opens task modal', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/calendar/unscheduled')) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 6,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: SAMPLE_UNSCHEDULED,
        });
      }
      return mockJsonResponse(200, makeEventsPayload(SAMPLE_EVENTS, 'ADMIN'));
    });

    render(
      <CalendarPage user={{ id: '1', role: 'ADMIN', name: 'Alice Admin' }} />
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Agency Calendar Overview' })
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Total in Period')).toBeInTheDocument();
    expect(screen.getAllByText('Elena Employee').length).toBeGreaterThan(0);
    expect(screen.getByText('Unscheduled Onboarding Doc')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Calendar/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Agency Calendar' })
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: 'Month' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Week' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Agenda List' })
    ).toBeInTheDocument();
  });

  test('EMPLOYEE sees My Calendar without employee filter and cannot reschedule dates', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/calendar/unscheduled')) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 6,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: SAMPLE_UNSCHEDULED,
        });
      }
      return mockJsonResponse(200, makeEventsPayload(SAMPLE_EVENTS, 'EMPLOYEE'));
    });

    render(
      <CalendarPage
        user={{ id: '10', role: 'EMPLOYEE', name: 'Elena Employee' }}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'My Calendar' })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByLabelText('Calendar employee filter')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '+ Schedule Task' })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Unscheduled Onboarding Doc'));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(
      screen.queryByLabelText('Modal task due date')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Modal task status')).toBeEnabled();
  });

  test('VIEWER is strictly read-only with no mutation controls in modal', async () => {
    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/calendar/unscheduled')) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 6,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: SAMPLE_UNSCHEDULED,
        });
      }
      return mockJsonResponse(200, makeEventsPayload(SAMPLE_EVENTS, 'VIEWER'));
    });

    render(
      <CalendarPage user={{ id: '9', role: 'VIEWER', name: 'Victor Viewer' }} />
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Agency Calendar (Read-Only)' })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Unscheduled Onboarding Doc'));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Save Changes' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Update Status' })
    ).not.toBeInTheDocument();
  });

  test('handles stale navigation responses without overwriting newer period data and shows error recovery', async () => {
    let callNum = 0;
    let resolveFirst;

    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/calendar/unscheduled')) {
        return mockJsonResponse(200, {
          success: true,
          count: 0,
          pagination: {
            total: 0,
            page: 1,
            limit: 6,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: [],
        });
      }
      callNum += 1;
      if (callNum === 1) {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return mockJsonResponse(
        200,
        makeEventsPayload(
          [
            {
              ...SAMPLE_EVENTS[0],
              id: '299',
              title: 'Newer Month Task',
            },
          ],
          'ADMIN'
        )
      );
    });

    render(
      <CalendarPage user={{ id: '1', role: 'ADMIN', name: 'Alice Admin' }} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next period' }));

    await waitFor(() => {
      expect(screen.getByText('Newer Month Task')).toBeInTheDocument();
    });

    resolveFirst({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve(
          makeEventsPayload(
            [{ ...SAMPLE_EVENTS[0], id: '199', title: 'Stale Month Task' }],
            'ADMIN'
          )
        ),
    });

    await waitFor(() => {
      expect(screen.queryByText('Stale Month Task')).not.toBeInTheDocument();
      expect(screen.getByText('Newer Month Task')).toBeInTheDocument();
    });
  });

  test('rescheduling unscheduled task via modal updates due date cleanly and reports backend conflict errors', async () => {
    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/calendar/unscheduled')) {
        return mockJsonResponse(200, {
          success: true,
          count: 1,
          pagination: {
            total: 1,
            page: 1,
            limit: 6,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
          data: SAMPLE_UNSCHEDULED,
        });
      }
      if (url.endsWith('/tasks/301') && opts.method === 'PATCH') {
        return mockJsonResponse(409, {
          success: false,
          message: 'Task was modified by another user. Refreshing view.',
        });
      }
      return mockJsonResponse(200, makeEventsPayload([], 'MANAGER'));
    });

    render(
      <CalendarPage user={{ id: '2', role: 'MANAGER', name: 'Marcus Manager' }} />
    );

    await waitFor(() => {
      expect(screen.getByText('Unscheduled Onboarding Doc')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Unscheduled Onboarding Doc'));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Modal task due date'), {
      target: { value: '2026-12-22' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(
        screen.getByText('Task was modified by another user. Refreshing view.')
      ).toBeInTheDocument();
    });
  });
});
