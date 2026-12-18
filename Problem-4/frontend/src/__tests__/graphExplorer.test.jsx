import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import GraphExplorerPage from '../components/GraphExplorerPage';
import * as graphApi from '../api/graphApi';

vi.mock('cytoscape', () => ({
  default: vi.fn(() => ({
    on: vi.fn(),
    destroy: vi.fn(),
    zoom: vi.fn(() => 1),
    width: vi.fn(() => 800),
    height: vi.fn(() => 460),
    fit: vi.fn(),
    nodes: vi.fn(() => ({ removeClass: vi.fn() })),
    $id: vi.fn(() => ({ addClass: vi.fn() })),
  })),
}));

vi.mock('../api/graphApi', () => ({
  fetchGraphOverview: vi.fn(),
  fetchGraphNode: vi.fn(),
  fetchGraphNodeNeighbors: vi.fn(),
  fetchGraphNodeDetails: vi.fn(),
}));

const sampleOverview = {
  data: {
    nodes: [
      { id: 'agency:1', entityType: 'agency', label: 'Alpha Agency', meta: {} },
      { id: 'department:2', entityType: 'department', label: 'Engineering', meta: {} },
      { id: 'team:3', entityType: 'team', label: 'Backend Team', meta: {} },
      { id: 'client:4', entityType: 'client', label: 'Acme Corp', meta: {} },
    ],
    edges: [
      {
        id: 'AGENCY_HAS_DEPARTMENT:agency:1->department:2',
        source: 'agency:1',
        target: 'department:2',
        relationshipType: 'AGENCY_HAS_DEPARTMENT',
        label: 'has department',
      },
      {
        id: 'CLIENT_ASSIGNED_TEAM:client:4->team:3',
        source: 'client:4',
        target: 'team:3',
        relationshipType: 'CLIENT_ASSIGNED_TEAM',
        label: 'supported by',
      },
    ],
    meta: {
      view: 'overview',
      truncated: false,
      limits: { maxNodes: 40, maxEdges: 80 },
      counts: { returnedNodes: 4, returnedEdges: 2 },
    },
  },
};

describe('Graph Phase 1: Agency Relationship Explorer UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    graphApi.fetchGraphOverview.mockResolvedValue(sampleOverview);
    graphApi.fetchGraphNodeDetails.mockResolvedValue({
      data: {
        details: {
          type: 'team',
          name: 'Backend Team',
          status: 'ACTIVE',
          activeMemberCount: 4,
          accessibleClientCount: 1,
        },
      },
    });
    graphApi.fetchGraphNodeNeighbors.mockResolvedValue({
      data: {
        anchorNodeId: 'team:3',
        nodes: [
          { id: 'team:3', entityType: 'team', label: 'Backend Team', meta: {} },
          { id: 'employee:9', entityType: 'employee', label: 'Alice Dev', meta: {} },
        ],
        edges: [
          {
            id: 'TEAM_HAS_MEMBER:team:3->employee:9',
            source: 'team:3',
            target: 'employee:9',
            relationshipType: 'TEAM_HAS_MEMBER',
            label: 'has member',
          },
        ],
        meta: { truncated: false },
      },
    });
  });

  test('renders loading state, graph overview, toolbar interactions, node inspection, neighbor expansion, and closing side panel', async () => {
    let resolveDeferred;
    graphApi.fetchGraphOverview.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDeferred = resolve;
      })
    );

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(screen.getByText('Loading relationship graph...')).toBeInTheDocument();

    resolveDeferred(sampleOverview);

    expect(await screen.findByText('Visible Entities (4)')).toBeInTheDocument();
    expect(screen.getByTestId('graph-canvas')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'team: Backend Team' }));
    expect(await screen.findByText('ID: team:3')).toBeInTheDocument();
    expect(await screen.findByText('4')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Expand Connected Nodes' })
    );
    expect(await screen.findByText('Visible Entities (5)')).toBeInTheDocument();
    expect(screen.getByText('Alice Dev')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close detail panel' }));
    expect(
      screen.getByText(/Click any node in the graph/i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search graph entities'), {
      target: { value: 'Backend' },
    });
    await waitFor(() => {
      expect(graphApi.fetchGraphOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'Backend' }),
        expect.any(Object)
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Teams' }));
    await waitFor(() => {
      expect(graphApi.fetchGraphOverview).toHaveBeenLastCalledWith(
        expect.objectContaining({ entity_types: ['team'] }),
        expect.any(Object)
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fit graph to view' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  });

  test('renders empty state when graph returns zero nodes', async () => {
    graphApi.fetchGraphOverview.mockResolvedValueOnce({
      data: {
        nodes: [],
        edges: [],
        meta: { view: 'overview', truncated: false, counts: { returnedNodes: 0, returnedEdges: 0 } },
      },
    });

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(
      await screen.findByText('No graph nodes match your current filters or permissions.')
    ).toBeInTheDocument();
  });

  test('renders error state and retries cleanly', async () => {
    graphApi.fetchGraphOverview.mockRejectedValueOnce(
      new Error('Graph query failed')
    );

    render(<GraphExplorerPage user={{ id: '1', role: 'ADMIN' }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Graph query failed');

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Visible Entities (4)')).toBeInTheDocument();
  });

  test('renders unauthorized state for missing permission or 403 API denial', async () => {
    const onBack = vi.fn();
    render(<GraphExplorerPage user={{ id: '9', role: 'UNKNOWN' }} onBack={onBack} />);
    expect(screen.getByText('403 — Unauthorized')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Workspace' }));
    expect(onBack).toHaveBeenCalled();

    const err403 = new Error('Forbidden graph access');
    err403.status = 403;
    graphApi.fetchGraphOverview.mockRejectedValueOnce(err403);

    render(<GraphExplorerPage user={{ id: '2', role: 'EMPLOYEE' }} />);
    expect(await screen.findByText('403 — Unauthorized')).toBeInTheDocument();
    expect(screen.getByText('Forbidden graph access')).toBeInTheDocument();
  });
});
