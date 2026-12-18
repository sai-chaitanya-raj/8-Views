import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import GraphExplorerPage from '../components/GraphExplorerPage';
import * as graphApi from '../api/graphApi';
import * as orgApi from '../api/orgApi';

function createChainCollection() {
  const col = {
    remove: vi.fn(),
    removeClass: vi.fn(() => col),
    addClass: vi.fn(() => col),
    union: vi.fn(() => col),
    forEach: vi.fn(),
    not: vi.fn(() => col),
    edges: vi.fn(() => col),
    nodes: vi.fn(() => col),
    layout: vi.fn(() => ({ run: vi.fn() })),
  };
  return col;
}

const mockCyInstance = {
  on: vi.fn(),
  destroy: vi.fn(),
  zoom: vi.fn(() => 1),
  width: vi.fn(() => 900),
  height: vi.fn(() => 520),
  fit: vi.fn(),
  add: vi.fn(),
  elements: vi.fn(() => createChainCollection()),
  edges: vi.fn(() => createChainCollection()),
  nodes: vi.fn(() => createChainCollection()),
  layout: vi.fn(() => ({ run: vi.fn() })),
  getElementById: vi.fn(() => ({
    length: 1,
    position: vi.fn(() => ({ x: 120, y: 140 })),
    addClass: vi.fn(),
    closedNeighborhood: vi.fn(() => createChainCollection()),
  })),
};

vi.mock('cytoscape', () => ({
  default: vi.fn(() => mockCyInstance),
}));

vi.mock('../api/graphApi', () => ({
  fetchOrgGraphOverview: vi.fn(),
  expandOrgDepartment: vi.fn(),
  expandOrgTeam: vi.fn(),
  expandOrgEmployee: vi.fn(),
  fetchGraphNodeNeighbors: vi.fn(),
  fetchGraphNodeDetails: vi.fn(),
}));

vi.mock('../api/orgApi', () => ({
  fetchDepartments: vi.fn(),
  fetchTeams: vi.fn(),
}));

const sampleOrgOverview = {
  data: {
    nodes: [
      { id: 'agency:1', entityType: 'agency', label: 'Alpha Agency', meta: {} },
      {
        id: 'department:2',
        entityType: 'department',
        label: 'Engineering',
        meta: { active: true, teamCount: 1 },
      },
      {
        id: 'team:3',
        entityType: 'team',
        label: 'Backend Team',
        meta: { active: true, departmentId: '2', departmentName: 'Engineering', activeMemberCount: 1 },
      },
    ],
    edges: [
      {
        id: 'contains_department:agency:1->department:2',
        source: 'agency:1',
        target: 'department:2',
        relationshipType: 'contains_department',
        label: 'contains department',
      },
      {
        id: 'contains_team:department:2->team:3',
        source: 'department:2',
        target: 'team:3',
        relationshipType: 'contains_team',
        label: 'contains team',
      },
    ],
    meta: {
      view: 'organization_overview',
      truncated: false,
      limits: { maxNodes: 80, maxEdges: 140 },
      counts: { returnedNodes: 3, returnedEdges: 2 },
    },
  },
};

describe('Graph Phase 2: Organization Graph UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    orgApi.fetchDepartments.mockResolvedValue({
      data: [{ id: '2', name: 'Engineering' }],
    });
    orgApi.fetchTeams.mockResolvedValue({
      data: [{ id: '3', name: 'Backend Team', department_id: '2' }],
    });
    graphApi.fetchOrgGraphOverview.mockResolvedValue(sampleOrgOverview);

    graphApi.fetchGraphNodeDetails.mockImplementation(async (nodeId) => {
      if (nodeId === 'department:2') {
        return {
          data: {
            details: {
              type: 'department',
              name: 'Engineering',
              active: true,
              teamCount: 1,
              teams: [{ id: 'team:3', name: 'Backend Team' }],
            },
          },
        };
      }
      if (nodeId === 'employee:9') {
        return {
          data: {
            details: {
              type: 'employee',
              name: 'Alice Dev',
              email: 'alice@agency.com',
              role: 'EMPLOYEE',
              status: 'ACTIVE',
              jobTitle: 'Staff Engineer',
              teams: [{ id: 'team:3', name: 'Backend Team' }],
            },
          },
        };
      }
      return {
        data: {
          details: {
            type: 'team',
            name: 'Backend Team',
            active: true,
            departmentName: 'Engineering',
            activeMemberCount: 1,
              managers: [{ id: 'employee:1', name: 'Raj Boss' }],
              members: [{ id: 'employee:9', name: 'Alice Dev', jobTitle: 'Staff Engineer' }],
          },
        },
      };
    });

    graphApi.expandOrgDepartment.mockResolvedValue({
      data: {
        anchorNodeId: 'department:2',
        nodes: [
          { id: 'department:2', entityType: 'department', label: 'Engineering', meta: {} },
          { id: 'team:3', entityType: 'team', label: 'Backend Team', meta: {} },
        ],
        edges: [
          {
            id: 'contains_team:department:2->team:3',
            source: 'department:2',
            target: 'team:3',
            relationshipType: 'contains_team',
            label: 'contains team',
          },
        ],
        meta: { truncated: false },
      },
    });

    graphApi.expandOrgTeam.mockResolvedValue({
      data: {
        anchorNodeId: 'team:3',
        nodes: [
          { id: 'team:3', entityType: 'team', label: 'Backend Team', meta: {} },
          {
            id: 'employee:9',
            entityType: 'employee',
            label: 'Alice Dev',
            meta: { jobTitle: 'Staff Engineer', role: 'EMPLOYEE', status: 'ACTIVE' },
          },
        ],
        edges: [
          {
            id: 'belongs_to_team:employee:9->team:3',
            source: 'employee:9',
            target: 'team:3',
            relationshipType: 'belongs_to_team',
            label: 'belongs to team',
          },
        ],
        meta: { truncated: false },
      },
    });

    graphApi.expandOrgEmployee.mockResolvedValue({
      data: {
        anchorNodeId: 'employee:9',
        nodes: [
          {
            id: 'employee:9',
            entityType: 'employee',
            label: 'Alice Dev',
            meta: { jobTitle: 'Staff Engineer', role: 'EMPLOYEE', status: 'ACTIVE' },
          },
          {
            id: 'employee:1',
            entityType: 'employee',
            label: 'Raj Boss',
            meta: { jobTitle: 'CTO', role: 'ADMIN', status: 'ACTIVE' },
          },
        ],
        edges: [
          {
            id: 'reports_to:employee:9->employee:1',
            source: 'employee:9',
            target: 'employee:1',
            relationshipType: 'reports_to',
            label: 'reports to',
          },
        ],
        meta: { truncated: false },
      },
    });
  });

  test('renders loading state, organization overview, progressive click-to-expand without duplication, node switching, collapse branch, and side panel close preserving selection', async () => {
    let resolveDeferred;
    graphApi.fetchOrgGraphOverview.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDeferred = resolve;
      })
    );

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(screen.getByText('Loading organization graph...')).toBeInTheDocument();

    resolveDeferred(sampleOrgOverview);

    expect(await screen.findByText('Visible Organization Entities (3)')).toBeInTheDocument();
    expect(screen.getByTestId('graph-canvas')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'department: Engineering' }));
    expect(await screen.findByText('ID: department:2')).toBeInTheDocument();
    expect(graphApi.expandOrgDepartment).toHaveBeenCalledWith('2', {
      status: 'ACTIVE',
    });

    fireEvent.click(screen.getByRole('button', { name: 'team: Backend Team' }));
    expect(await screen.findByText('ID: team:3')).toBeInTheDocument();
    expect(await screen.findByText('Visible Organization Entities (4)')).toBeInTheDocument();
    expect(screen.getByText('Alice Dev')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refresh Expansion' }));
    await waitFor(() => {
      expect(graphApi.expandOrgTeam).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText('Visible Organization Entities (4)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'employee: Alice Dev' }));
    expect(await screen.findByText('ID: employee:9')).toBeInTheDocument();
    expect(await screen.findByText('Visible Organization Entities (5)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Branch' }));
    expect(await screen.findByText('Visible Organization Entities (4)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close detail panel' }));
    expect(screen.getByRole('button', { name: 'Open Details' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open Details' }));
    expect(screen.getByRole('button', { name: 'Close detail panel' })).toBeInTheDocument();
  });

  test('applies debounced search, job title, department, team, ADMIN role/status filters, and viewport controls', async () => {
    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(await screen.findByText('Visible Organization Entities (3)')).toBeInTheDocument();

    expect(screen.getByLabelText('Filter by agency role')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by membership status')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search organization entities'), {
      target: { value: 'Backend' },
    });
    await waitFor(
      () => {
        expect(graphApi.fetchOrgGraphOverview).toHaveBeenLastCalledWith(
          expect.objectContaining({ search: 'Backend' }),
          expect.any(Object)
        );
      },
      { timeout: 1500 }
    );

    fireEvent.change(screen.getByLabelText('Filter by job title'), {
      target: { value: 'Engineer' },
    });
    await waitFor(
      () => {
        expect(graphApi.fetchOrgGraphOverview).toHaveBeenLastCalledWith(
          expect.objectContaining({ job_title: 'Engineer' }),
          expect.any(Object)
        );
      },
      { timeout: 1500 }
    );

    fireEvent.change(screen.getByLabelText('Filter by department'), {
      target: { value: '2' },
    });
    await waitFor(() => {
      expect(graphApi.fetchOrgGraphOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ department_id: '2' }),
        expect.any(Object)
      );
    });

    fireEvent.change(screen.getByLabelText('Filter by team'), {
      target: { value: '3' },
    });
    await waitFor(() => {
      expect(graphApi.fetchOrgGraphOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ team_id: '3' }),
        expect.any(Object)
      );
    });

    fireEvent.change(screen.getByLabelText('Filter by agency role'), {
      target: { value: 'EMPLOYEE' },
    });
    await waitFor(() => {
      expect(graphApi.fetchOrgGraphOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'EMPLOYEE' }),
        expect.any(Object)
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fit graph to view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Visible Organization Entities (3)')).toBeInTheDocument();
  });

  test('restricts privileged role and status filter controls for EMPLOYEE users', async () => {
    render(<GraphExplorerPage user={{ id: '9', role: 'EMPLOYEE' }} />);
    expect(await screen.findByText('Visible Organization Entities (3)')).toBeInTheDocument();

    expect(screen.queryByLabelText('Filter by agency role')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by membership status')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Search organization entities')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter by department')).toBeInTheDocument();
  });

  test('renders empty state when organization graph returns zero nodes', async () => {
    graphApi.fetchOrgGraphOverview.mockResolvedValueOnce({
      data: {
        nodes: [],
        edges: [],
        meta: {
          view: 'organization_overview',
          truncated: false,
          counts: { returnedNodes: 0, returnedEdges: 0 },
        },
      },
    });

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(
      await screen.findByText('No organization entities match your current filters or permissions.')
    ).toBeInTheDocument();
  });

  test('renders error state and retries cleanly', async () => {
    graphApi.fetchOrgGraphOverview.mockRejectedValueOnce(
      new Error('Organization graph failed')
    );

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Organization graph failed');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Visible Organization Entities (3)')).toBeInTheDocument();
  });

  test('renders unauthorized state for missing permission or 403 API denial', async () => {
    const onBack = vi.fn();
    render(<GraphExplorerPage user={{ id: '9', role: 'UNKNOWN' }} onBack={onBack} />);
    expect(screen.getByText('403 — Unauthorized')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Workspace' }));
    expect(onBack).toHaveBeenCalled();

    const err403 = new Error('Forbidden organization graph access');
    err403.status = 403;
    graphApi.fetchOrgGraphOverview.mockRejectedValueOnce(err403);

    render(<GraphExplorerPage user={{ id: '2', role: 'EMPLOYEE' }} />);
    expect(await screen.findByText('403 — Unauthorized')).toBeInTheDocument();
    expect(screen.getByText('Forbidden organization graph access')).toBeInTheDocument();
  });
});
