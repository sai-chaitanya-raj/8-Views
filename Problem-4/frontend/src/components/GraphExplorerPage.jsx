import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  fetchGraphOverview,
  fetchGraphNodeNeighbors,
  fetchGraphNodeDetails,
} from '../api/graphApi';
import { PERMISSION_KEYS, hasPermission } from '../utils/permissions';
import GraphToolbar from './GraphToolbar';
import GraphCanvas from './GraphCanvas';
import GraphDetailPanel from './GraphDetailPanel';

function mergeGraphElements(existingNodes, existingEdges, nextNodes, nextEdges) {
  const nodeMap = new Map(existingNodes.map((n) => [n.id, n]));
  for (const n of nextNodes || []) {
    if (!nodeMap.has(n.id)) {
      nodeMap.set(n.id, n);
    }
  }
  const edgeMap = new Map(existingEdges.map((e) => [e.id, e]));
  for (const e of nextEdges || []) {
    if (!edgeMap.has(e.id)) {
      edgeMap.set(e.id, e);
    }
  }
  return {
    nodes: Array.from(nodeMap.values()),
    edges: Array.from(edgeMap.values()),
  };
}

export default function GraphExplorerPage({ user, onBack }) {
  const canViewGraph = hasPermission(user, PERMISSION_KEYS.GRAPH_READ);
  const canvasRef = useRef(null);

  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [meta, setMeta] = useState(null);
  const [search, setSearch] = useState('');
  const [selectedTypes, setSelectedTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unauthorized, setUnauthorized] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [expanding, setExpanding] = useState(false);

  useEffect(() => {
    if (!canViewGraph) {
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    fetchGraphOverview(
      {
        search,
        entity_types: selectedTypes,
      },
      { signal: controller.signal }
    )
      .then((res) => {
        if (!active) return;
        const payload = res?.data || {};
        setNodes(payload.nodes || []);
        setEdges(payload.edges || []);
        setMeta(payload.meta || null);
        setUnauthorized(false);
        setError('');
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        if (err?.status === 403) {
          setUnauthorized(true);
          setError(err.message || 'You do not have permission to view this graph.');
        } else {
          setUnauthorized(false);
          setError(err.message || 'Failed to load agency relationship graph.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canViewGraph, search, selectedTypes, reloadTick]);

  const handleSelectNode = useCallback(async (nodeId) => {
    setSelectedNodeId(nodeId);
    setDetailsLoading(true);
    setDetailsError('');
    try {
      const res = await fetchGraphNodeDetails(nodeId);
      setDetails(res?.data?.details || null);
    } catch (err) {
      setDetails(null);
      setDetailsError(err.message || 'Failed to load node details.');
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  const handleExpandNeighbors = useCallback(async (nodeId) => {
    setExpanding(true);
    setDetailsError('');
    try {
      const res = await fetchGraphNodeNeighbors(nodeId, { depth: 1 });
      const payload = res?.data || {};
      setNodes((prevNodes) => {
        const merged = mergeGraphElements(
          prevNodes,
          [],
          payload.nodes,
          []
        );
        return merged.nodes;
      });
      setEdges((prevEdges) => {
        const merged = mergeGraphElements(
          [],
          prevEdges,
          [],
          payload.edges
        );
        return merged.edges;
      });
      if (payload.meta) {
        setMeta((prev) => ({
          ...(prev || {}),
          truncated: Boolean(payload.meta.truncated),
        }));
      }
    } catch (err) {
      setDetailsError(err.message || 'Failed to expand connected nodes.');
    } finally {
      setExpanding(false);
    }
  }, []);

  const handleToggleType = useCallback((typeValue) => {
    setLoading(true);
    setError('');
    setSelectedNodeId(null);
    setDetails(null);
    setSelectedTypes((prev) =>
      prev.includes(typeValue)
        ? prev.filter((item) => item !== typeValue)
        : [...prev, typeValue]
    );
  }, []);

  const handleSearchChange = useCallback((val) => {
    setLoading(true);
    setError('');
    setSearch(val);
  }, []);

  const handleReset = useCallback(() => {
    setLoading(true);
    setError('');
    setSearch('');
    setSelectedTypes([]);
    setSelectedNodeId(null);
    setDetails(null);
    setDetailsError('');
    setReloadTick((t) => t + 1);
  }, []);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  if (!canViewGraph || unauthorized) {
    return (
      <section className="page-section">
        <div className="state-box" role="alert">
          <h2>403 — Unauthorized</h2>
          <p>
            {error ||
              'You do not have permission to access the Agency Relationship Explorer.'}
          </p>
          {onBack && (
            <button type="button" className="btn-primary" onClick={onBack}>
              Back to Workspace
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Agency Relationship Explorer</h1>
          <p className="subtitle">
            Interactive map of agency structure, teams, and client assignments.
          </p>
        </div>
        {meta?.counts && (
          <span className="badge badge-neutral">
            {nodes.length} nodes • {edges.length} edges
          </span>
        )}
      </div>

      <GraphToolbar
        search={search}
        selectedTypes={selectedTypes}
        onSearchChange={handleSearchChange}
        onToggleType={handleToggleType}
        onReset={handleReset}
        onZoomIn={() => canvasRef.current?.zoomIn()}
        onZoomOut={() => canvasRef.current?.zoomOut()}
        onFitView={() => canvasRef.current?.fit()}
        loading={loading}
      />

      {meta?.truncated && (
        <div className="analytics-definition-note">
          <strong>Bounded Graph View:</strong> Displaying up to{' '}
          {meta.limits?.maxNodes || 40} nodes and {meta.limits?.maxEdges || 80}{' '}
          edges. Use search filters or node expansion to explore deeper relationships.
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              setLoading(true);
              setError('');
              setReloadTick((t) => t + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading relationship graph...
        </div>
      ) : nodes.length === 0 ? (
        <div className="state-box">
          No graph nodes match your current filters or permissions.
        </div>
      ) : (
        <div className="graph-explorer-layout">
          <div className="graph-main-column">
            <GraphCanvas
              ref={canvasRef}
              nodes={nodes}
              edges={edges}
              selectedNodeId={selectedNodeId}
              onSelectNode={handleSelectNode}
            />

            <div className="inline-form-card graph-node-index">
              <div className="overview-panel-header">
                <h3>Visible Entities ({nodes.length})</h3>
                <span className="muted">Click an entity to inspect or expand</span>
              </div>
              <div className="graph-node-chips">
                {nodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    aria-label={`${n.entityType}: ${n.label}`}
                    className={`graph-node-chip${
                      selectedNodeId === n.id ? ' graph-node-chip-selected' : ''
                    }`}
                    onClick={() => handleSelectNode(n.id)}
                  >
                    <span className="graph-chip-type">{n.entityType}</span>
                    <span>{n.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <GraphDetailPanel
            selectedNode={selectedNode}
            details={details}
            detailsLoading={detailsLoading}
            detailsError={detailsError}
            expanding={expanding}
            onExpandNeighbors={handleExpandNeighbors}
            onClose={() => {
              setSelectedNodeId(null);
              setDetails(null);
              setDetailsError('');
            }}
          />
        </div>
      )}
    </section>
  );
}
