import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import AnalyticsPage from '../components/AnalyticsPage';
import * as analyticsApi from '../api/analyticsApi';

vi.mock('../api/analyticsApi', () => ({
  fetchAnalyticsFilters: vi.fn(),
  fetchAgencyAnalytics: vi.fn(),
  fetchTaskPerformanceAnalytics: vi.fn(),
  fetchDepartmentAnalytics: vi.fn(),
  fetchTeamAnalytics: vi.fn(),
  fetchEmployeeAnalytics: vi.fn(),
  fetchEmployeeAnalyticsById: vi.fn(),
  fetchClientAnalytics: vi.fn(),
  fetchClientAnalyticsById: vi.fn(),
}));

const sampleAgencyResponse = {
  data: {
    scope: 'agency',
    organizationCounts: {
      activeClients: 5,
      archivedClients: 1,
      activeEmployees: 12,
      suspendedEmployees: 2,
      activeDepartments: 3,
      activeTeams: 6,
      inactiveTeams: 1,
    },
    summary: {
      totalTasks: 20,
      completedTasks: 8,
      inProgressTasks: 6,
      pendingTasks: 6,
      overdueTasks: 3,
      dueSoonTasks: 4,
      withoutAssignee: 2,
      withoutDueDate: 1,
      completionRate: 40,
      overdueRate: 15,
      avgCompletionHours: null,
      completedSampleSize: 0,
      untrackedCompletedCount: 8,
    },
    statusDistribution: [
      { status: 'todo', label: 'To Do', count: 6 },
      { status: 'in_progress', label: 'In Progress', count: 6 },
      { status: 'done', label: 'Done', count: 8 },
    ],
    priorityDistribution: [
      { priority: 'high', label: 'High', count: 5 },
      { priority: 'medium', label: 'Medium', count: 10 },
      { priority: 'low', label: 'Low', count: 5 },
    ],
    overdueTasks: {
      items: [
        {
          id: '101',
          title: 'Overdue Audit',
          status: 'in_progress',
          priority: 'high',
          due_date: '2026-12-10',
          client: { id: '10', name: 'Acme Corp' },
          assignee: { id: '7', name: 'Alice' },
          teams: [{ id: '3', name: 'Backend' }],
        },
      ],
      pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
    },
    upcomingDeadlines: {
      items: [],
      pagination: { total: 0, page: 1, limit: 10, totalPages: 1 },
    },
    definitions: {
      timezone: 'UTC',
      referenceDateUtc: '2026-12-18',
      deduplicationRule: 'Distinct tasks.',
      completionTimestampSource: 'Verified TASK_COMPLETED logs.',
    },
  },
};

describe('Phase 7 Reporting, Analytics & Agency Dashboard UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsApi.fetchAnalyticsFilters.mockResolvedValue({
      data: {
        departments: [{ id: '1', name: 'Engineering' }],
        teams: [{ id: '3', name: 'Backend', department_id: '1' }],
        clients: [{ id: '10', name: 'Acme Corp' }],
        employees: [{ id: '7', name: 'Alice', role: 'EMPLOYEE' }],
      },
    });
    analyticsApi.fetchAgencyAnalytics.mockResolvedValue(sampleAgencyResponse);
    analyticsApi.fetchTaskPerformanceAnalytics.mockResolvedValue({
      data: {
        ...sampleAgencyResponse.data,
        tasks: sampleAgencyResponse.data.overdueTasks,
      },
    });
    analyticsApi.fetchDepartmentAnalytics.mockResolvedValue({
      data: {
        departments: [
          {
            department_id: '1',
            name: 'Engineering',
            activeTeamCount: 1,
            completionRate: 50,
            totalUniqueTasks: 4,
            completedTasks: 2,
            inProgressTasks: 1,
            overdueTasks: 1,
            memberAssignedTotal: 3,
            teamAssigned: { total: 3, unassignedWorkload: 1 },
            teams: [
              {
                team_id: '3',
                name: 'Backend',
                totalTasks: 3,
                completedTasks: 1,
                inProgressTasks: 1,
                overdueTasks: 1,
                unassignedIndividualTasks: 1,
              },
            ],
          },
        ],
        multiDepartmentOverlapCount: 0,
      },
    });
    analyticsApi.fetchTeamAnalytics.mockResolvedValue({
      data: {
        teams: [
          {
            team_id: '3',
            name: 'Backend',
            department: { id: '1', name: 'Engineering' },
            activeMemberCount: 1,
            managers: [{ user_id: '2', name: 'Eng Lead' }],
            members: [
              {
                user_id: '7',
                name: 'Alice',
                job_title: 'API Engineer',
                assignedTeamTasks: 2,
                completedTeamTasks: 1,
                inProgressTeamTasks: 1,
                overdueTeamTasks: 0,
              },
            ],
            summary: {
              totalAssignedTasks: 3,
              completedTasks: 1,
              inProgressTasks: 1,
              pendingTasks: 1,
              overdueTasks: 1,
              dueSoonTasks: 1,
              unassignedIndividualCount: 1,
              completionRate: 33.3,
            },
          },
        ],
      },
    });
    analyticsApi.fetchEmployeeAnalytics.mockResolvedValue({
      data: {
        notice: 'Workload and activity indicators only.',
        employees: [
          {
            user_id: '7',
            name: 'Alice',
            role: 'EMPLOYEE',
            job_title: 'API Engineer',
            assignedWorkload: {
              total: 5,
              completed: 2,
              inProgress: 2,
              overdue: 1,
              dueSoon: 1,
              avgCompletionHours: 4.5,
              completedSampleSize: 2,
            },
            createdActivity: { totalCreated: 1 },
          },
        ],
      },
    });
    analyticsApi.fetchClientAnalytics.mockResolvedValue({
      data: {
        clients: [
          {
            client_id: '10',
            name: 'Acme Corp',
            status: 'active',
            owner: { id: '2', name: 'Eng Lead' },
            totalTasks: 6,
            completedTasks: 3,
            inProgressTasks: 2,
            pendingTasks: 1,
            overdueTasks: 1,
            dueSoonTasks: 2,
            completionRate: 50,
          },
        ],
        pagination: { total: 1, page: 1, totalPages: 1, hasPrev: false, hasNext: false },
      },
    });
    analyticsApi.fetchClientAnalyticsById.mockResolvedValue({
      data: {
        clientAnalytics: {
          client_id: '10',
          name: 'Acme Corp',
          effectiveAccessLevel: 'MANAGE',
        },
        summary: { avgCompletionHours: 3.2 },
        upcomingDeadlines: { items: [], pagination: { total: 0, page: 1, totalPages: 1 } },
        overdueTasks: sampleAgencyResponse.data.overdueTasks,
      },
    });
  });

  test('renders Admin Agency Overview, charts, unavailable avg state, and updates filters', async () => {
    render(<AnalyticsPage user={{ id: '1', role: 'ADMIN' }} />);

    expect(await screen.findByText('Reporting & Analytics')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Agency Overview' })).toBeInTheDocument();
    expect(screen.getByText('Task Distribution by Status')).toBeInTheDocument();
    expect(screen.getByText('Task Distribution by Priority')).toBeInTheDocument();
    expect(screen.queryByText(/Tasks Created vs\. Completed/i)).not.toBeInTheDocument();
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Overdue Audit')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Priority'), {
      target: { value: 'high' },
    });

    await waitFor(() => {
      expect(analyticsApi.fetchAgencyAnalytics).toHaveBeenCalledWith(
        expect.objectContaining({ priority: 'high' }),
        expect.any(Object)
      );
    });

    fireEvent.change(screen.getByLabelText('Created From'), {
      target: { value: '2026-12-20' },
    });
    fireEvent.change(screen.getByLabelText('Created To'), {
      target: { value: '2026-12-10' },
    });

    expect(
      await screen.findByText('Start date cannot be after end date.')
    ).toBeInTheDocument();
  });

  test('hides Agency Overview from EMPLOYEE/VIEWER and hides Employees from VIEWER', async () => {
    const { rerender } = render(<AnalyticsPage user={{ id: '7', role: 'EMPLOYEE' }} />);

    await waitFor(() => {
      expect(analyticsApi.fetchTaskPerformanceAnalytics).toHaveBeenCalled();
    });
    expect(
      screen.queryByRole('tab', { name: 'Agency Overview' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('tab', { name: 'My Workload' })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Assignee')).not.toBeInTheDocument();

    rerender(<AnalyticsPage user={{ id: '8', role: 'VIEWER' }} />);
    await waitFor(() => {
      expect(analyticsApi.fetchTaskPerformanceAnalytics).toHaveBeenCalled();
    });
    expect(
      screen.queryByRole('tab', { name: 'Employees' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: 'My Workload' })
    ).not.toBeInTheDocument();
  });

  test('switches between Departments, Teams, Employees, Clients and inspects client analytics detail', async () => {
    render(<AnalyticsPage user={{ id: '1', role: 'ADMIN' }} />);

    expect(await screen.findByText('Overdue Audit')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Departments' }));
    expect(await screen.findByText(/Team-Assigned: 3/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Teams' }));
    expect(
      await screen.findByText(/Unassigned Individual Responsibility: 1/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Employees' }));
    expect(
      await screen.findByText('Workload and activity indicators only.')
    ).toBeInTheDocument();
    expect(await screen.findByText(/Created by User: 1/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Clients' }));
    expect(await screen.findByText('Inspect Analytics')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Analytics' }));
    expect(
      await screen.findByText(/Acme Corp — Client Delivery Analytics/i)
    ).toBeInTheDocument();
  });

  test('displays error state and retries cleanly', async () => {
    analyticsApi.fetchAgencyAnalytics.mockRejectedValueOnce(
      new Error('Analytics service failed')
    );

    render(<AnalyticsPage user={{ id: '1', role: 'ADMIN' }} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Analytics service failed'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Overdue Audit')).toBeInTheDocument();
  });
});
