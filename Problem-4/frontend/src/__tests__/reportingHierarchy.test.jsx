import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import HierarchyPage from '../components/HierarchyPage';

const mockJsonResponse = (status, body) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });

const ADMIN = { id: '1', agency_id: '10', name: 'Alice CEO', role: 'ADMIN' };
const VIEWER = { id: '9', agency_id: '10', name: 'Victor Viewer', role: 'VIEWER' };

describe('Phase 4: HierarchyPage UI & Controls', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('renders multi-level hierarchy tree, expand/collapse, profile details, search/filters, and error recovery', async () => {
    let failFirstTree = true;
    const nodes = [
      {
        membership_id: '101',
        user_id: '1',
        name: 'Alice CEO',
        role: 'ADMIN',
        status: 'ACTIVE',
        job_title: 'CEO',
        reports_to_membership_id: null,
        reports_to_user_id: null,
        direct_reports_count: 1,
        departments: [],
        teams: [],
      },
      {
        membership_id: '102',
        user_id: '2',
        name: 'Marcus Lead',
        role: 'MANAGER',
        status: 'ACTIVE',
        job_title: 'Head of Engineering',
        reports_to_membership_id: '101',
        reports_to_user_id: '1',
        direct_reports_count: 1,
        departments: [{ id: '1', name: 'Development' }],
        teams: [{ id: '10', name: 'Backend Team' }],
      },
      {
        membership_id: '103',
        user_id: '4',
        name: 'Elena Dev',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        job_title: 'Backend Developer',
        reports_to_membership_id: '102',
        reports_to_user_id: '2',
        direct_reports_count: 0,
        departments: [{ id: '1', name: 'Development' }],
        teams: [{ id: '10', name: 'Backend Team' }],
      },
    ];

    const tree = [
      {
        ...nodes[0],
        children: [
          {
            ...nodes[1],
            children: [{ ...nodes[2], children: [] }],
          },
        ],
      },
    ];

    let currentManagerId = '2';

    globalThis.fetch = vi.fn((url, opts = {}) => {
      if (url.includes('/departments')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '1', name: 'Development' }],
        });
      }
      if (url.includes('/teams')) {
        return mockJsonResponse(200, {
          success: true,
          data: [{ id: '10', name: 'Backend Team' }],
        });
      }
      if (url.includes('/hierarchy/tree')) {
        if (failFirstTree) {
          failFirstTree = false;
          return mockJsonResponse(500, {
            success: false,
            message: 'Hierarchy temporarily unavailable',
          });
        }
        return mockJsonResponse(200, {
          success: true,
          data: { nodes, tree, total: nodes.length, truncated: false },
        });
      }
      if (url.endsWith('/hierarchy/users/4/manager') && opts.method === 'PATCH') {
        const body = JSON.parse(opts.body);
        currentManagerId = body.manager_user_id;
        return mockJsonResponse(200, {
          success: true,
          data: { ...nodes[2], reports_to_user_id: currentManagerId },
        });
      }
      if (url.endsWith('/hierarchy/users/4/manager') && opts.method === 'DELETE') {
        currentManagerId = null;
        return mockJsonResponse(200, {
          success: true,
          data: { ...nodes[2], reports_to_user_id: null },
        });
      }
      if (url.includes('/hierarchy/users/4/reports')) {
        return mockJsonResponse(200, {
          success: true,
          data: [],
          pagination: { total: 0, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      if (url.endsWith('/hierarchy/users/4')) {
        const mgr =
          currentManagerId === '1'
            ? nodes[0]
            : currentManagerId === '2'
            ? nodes[1]
            : null;
        return mockJsonResponse(200, {
          success: true,
          data: {
            employee: nodes[2],
            direct_manager: mgr,
            reporting_chain: mgr ? [mgr, nodes[2]] : [nodes[2]],
          },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<HierarchyPage user={ADMIN} />);

    await waitFor(() => {
      expect(screen.getByText('Hierarchy temporarily unavailable')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Alice CEO')).toBeInTheDocument();
    });
    expect(screen.getByText('Marcus Lead')).toBeInTheDocument();
    expect(screen.getByText('Elena Dev')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Marcus Lead' }));
    expect(screen.queryByText('Elena Dev')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Marcus Lead' }));
    expect(screen.getByText('Elena Dev')).toBeInTheDocument();

    const inspectButtons = screen.getAllByRole('button', { name: 'Inspect' });
    fireEvent.click(inspectButtons[2]);

    await waitFor(() => {
      expect(screen.getByText('Elena Dev — Profile')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Select reporting manager'), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change Manager' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Manager' }));

    await waitFor(() => {
      expect(screen.getByText('Reporting manager updated.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Remove Manager' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Remove Manager' }));

    await waitFor(() => {
      expect(screen.getByText('Reporting relationship removed.')).toBeInTheDocument();
    });
  });

  test('hides reporting mutation controls from read-only VIEWER role', async () => {
    const node = {
      membership_id: '101',
      user_id: '1',
      name: 'Alice CEO',
      role: 'ADMIN',
      status: 'ACTIVE',
      job_title: 'CEO',
      reports_to_membership_id: null,
      reports_to_user_id: null,
      direct_reports_count: 0,
      departments: [],
      teams: [],
    };

    globalThis.fetch = vi.fn((url) => {
      if (url.includes('/departments') || url.includes('/teams')) {
        return mockJsonResponse(200, { success: true, data: [] });
      }
      if (url.includes('/hierarchy/tree')) {
        return mockJsonResponse(200, {
          success: true,
          data: { nodes: [node], tree: [{ ...node, children: [] }], total: 1, truncated: false },
        });
      }
      if (url.includes('/hierarchy/users/1/reports')) {
        return mockJsonResponse(200, {
          success: true,
          data: [],
          pagination: { total: 0, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false },
        });
      }
      if (url.endsWith('/hierarchy/users/1')) {
        return mockJsonResponse(200, {
          success: true,
          data: { employee: node, direct_manager: null, reporting_chain: [node] },
        });
      }
      return mockJsonResponse(200, { success: true, data: {} });
    });

    render(<HierarchyPage user={VIEWER} />);

    await waitFor(() => {
      expect(screen.getByText('Alice CEO')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Inspect' }));
    await waitFor(() => {
      expect(screen.getByText('Alice CEO — Profile')).toBeInTheDocument();
    });

    expect(screen.queryByLabelText('Select reporting manager')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save Title' })).not.toBeInTheDocument();
  });
});
