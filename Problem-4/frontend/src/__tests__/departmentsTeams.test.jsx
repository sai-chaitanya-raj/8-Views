import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DepartmentsPage from '../components/DepartmentsPage';
import TeamsPage from '../components/TeamsPage';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const ADMIN = { id: '1', agency_id: '10', name: 'Alice Admin', role: 'ADMIN' };
const MANAGER = { id: '2', agency_id: '10', name: 'Marcus Manager', role: 'MANAGER' };
const VIEWER = { id: '9', agency_id: '10', name: 'Victor Viewer', role: 'VIEWER' };

describe('Phase 3: DepartmentsPage & TeamsPage UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('renders departments, handles error retry, and allows ADMIN to create and deactivate a department', async () => {
    let deptList = [
      {
        id: '1',
        name: 'Development',
        description: 'Engineering org',
        status: 'ACTIVE',
        team_count: 2,
      },
    ];
    let shouldFailFirstLoad = true;

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/departments/1/deactivate') && opts.method === 'PATCH') {
        deptList = deptList.map((d) =>
          d.id === '1' ? { ...d, status: 'INACTIVE' } : d
        );
        return mockJsonResponse(200, { success: true, data: deptList[0] });
      }
      if (url.endsWith('/departments') && opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        const created = {
          id: '2',
          name: body.name,
          description: body.description,
          status: 'ACTIVE',
          team_count: 0,
        };
        deptList = [...deptList, created];
        return mockJsonResponse(201, { success: true, data: created });
      }
      if (url.includes('/departments')) {
        if (shouldFailFirstLoad) {
          shouldFailFirstLoad = false;
          return mockJsonResponse(500, {
            success: false,
            message: 'Department service temporarily down',
          });
        }
        return mockJsonResponse(200, {
          success: true,
          data: deptList,
          pagination: {
            total: deptList.length,
            page: 1,
            limit: 10,
            totalPages: 1,
            hasNext: false,
            hasPrev: false,
          },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<DepartmentsPage user={ADMIN} />);

    await waitFor(() => {
      expect(
        screen.getByText('Department service temporarily down')
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Development')).toBeInTheDocument();
    });
    expect(screen.getByText('2 teams')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add Department' }));
    fireEvent.change(screen.getByPlaceholderText('e.g. Development'), {
      target: { value: 'Marketing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Department' }));

    await waitFor(() => {
      expect(screen.getByText('Marketing')).toBeInTheDocument();
    });

    const deactivateButtons = screen.getAllByRole('button', { name: 'Deactivate' });
    fireEvent.click(deactivateButtons[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Deactivate' }));

    await waitFor(() => {
      expect(screen.getByText('INACTIVE')).toBeInTheDocument();
    });
  });

  test('hides department mutation controls from VIEWER', async () => {
    globalThis.fetch = vi.fn(() =>
      mockJsonResponse(200, {
        success: true,
        data: [{ id: '1', name: 'Design', status: 'ACTIVE', team_count: 1 }],
        pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
      })
    );

    render(<DepartmentsPage user={VIEWER} />);

    await waitFor(() => {
      expect(screen.getByText('Design')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '+ Add Department' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });

  test('allows ADMIN/MANAGER to create teams, add and remove team members, while enforcing role visibility', async () => {
    let teamMembers = [
      {
        id: '50',
        team_id: '10',
        user_id: '4',
        status: 'ACTIVE',
        user: { id: '4', name: 'Elena Dev', email: 'elena@alpha.local', role: 'EMPLOYEE' },
      },
    ];
    let teams = [
      {
        id: '10',
        department_id: '1',
        name: 'Backend Team',
        description: 'Core services',
        status: 'ACTIVE',
        member_count: 1,
        department: { id: '1', name: 'Development', status: 'ACTIVE' },
        managers: [
          { id: '1', user_id: '2', user: { id: '2', name: 'Marcus Manager', email: 'marcus@alpha.local', role: 'MANAGER' } },
        ],
      },
    ];

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/auth/users')) {
        return mockJsonResponse(200, {
          success: true,
          data: [
            { id: '2', name: 'Marcus Manager', role: 'MANAGER', membership_status: 'ACTIVE' },
            { id: '4', name: 'Elena Dev', role: 'EMPLOYEE', membership_status: 'ACTIVE' },
            { id: '5', name: 'Evan QA', role: 'EMPLOYEE', membership_status: 'ACTIVE' },
          ],
        });
      }
      if (url.includes('/departments')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Development', status: 'ACTIVE', team_count: 1 }],
        });
      }
      if (url.endsWith('/teams/10/members/5') && opts.method === 'DELETE') {
        teamMembers = teamMembers.filter((m) => m.user_id !== '5');
        return mockJsonResponse(200, { success: true, data: { status: 'REMOVED' } });
      }
      if (url.endsWith('/teams/10/members') && opts.method === 'POST') {
        const added = {
          id: '51',
          team_id: '10',
          user_id: '5',
          status: 'ACTIVE',
          user: { id: '5', name: 'Evan QA', email: 'evan@alpha.local', role: 'EMPLOYEE' },
        };
        teamMembers = [...teamMembers, added];
        return mockJsonResponse(201, { success: true, data: added });
      }
      if (url.includes('/teams/10/members')) {
        return mockJsonResponse(200, { success: true, data: teamMembers });
      }
      if (url.endsWith('/teams/10')) {
        return mockJsonResponse(200, { success: true, data: teams[0] });
      }
      if (url.endsWith('/teams') && opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        const created = {
          id: '11',
          department_id: body.department_id,
          name: body.name,
          status: 'ACTIVE',
          member_count: 0,
          department: { id: '1', name: 'Development', status: 'ACTIVE' },
          managers: [],
        };
        teams = [...teams, created];
        return mockJsonResponse(201, { success: true, data: created });
      }
      if (url.includes('/teams')) {
        return mockJsonResponse(200, {
          success: true,
          data: teams,
          pagination: { total: teams.length, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<TeamsPage user={MANAGER} />);

    await waitFor(() => {
      expect(screen.getByText('Backend Team')).toBeInTheDocument();
    });
    expect(screen.getByText('1 member')).toBeInTheDocument();
    expect(screen.getByText(/Managers: Marcus Manager/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add Team' }));
    fireEvent.change(screen.getByLabelText('Team department'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Backend Team'), {
      target: { value: 'QA Team' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Team' }));

    await waitFor(() => {
      expect(screen.getByText('QA Team')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Manage & Members' })[0]);
    await waitFor(() => {
      expect(screen.getByText('Elena Dev')).toBeInTheDocument();
    });

    expect(screen.queryByLabelText('Select team manager')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Select employee to add'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Add Member' }));

    await waitFor(() => {
      expect(screen.getByText('Evan QA')).toBeInTheDocument();
    });

    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    fireEvent.click(removeButtons[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Remove' }));

    await waitFor(() => {
      expect(screen.queryByText('Evan QA')).not.toBeInTheDocument();
    });
  });
});
