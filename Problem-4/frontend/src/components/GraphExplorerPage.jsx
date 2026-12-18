import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  fetchOrgGraphOverview,
  expandOrgDepartment,
  expandOrgTeam,
  expandOrgEmployee,
  fetchGraphNodeNeighbors,
  fetchGraphNodeDetails,
} from '../api/graphApi';
import { fetchDepartments, fetchTeams } from '../api/orgApi';
import { PERMISSION_KEYS, ROLES, hasPermission } from '../utils/permissions';
import GraphToolbar from './GraphToolbar';
import GraphCanvas from './GraphCanvas';
import GraphDetailPanel from './GraphDetailPanel';

function mergeGraphElements(existingNodes, existingEdges, nextNodes, nextEdges) {
  const nodeMap = new Map(existingNodes.map((n) => [n.id, n]));
  const addedNodeIds = [];
  for (const n of nextNodes || []) {
    if (!nodeMap.has(n.id)) {
      nodeMap.set(n.id, n);
      addedNodeIds.push(n.id);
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
    addedNodeIds,
  };
}

function parseTypedId(nodeId) {
  const idx = nodeId.indexOf(':');
  if (idx === -1) return { entityType: '', rawId: '' };
  return {
    entityType: nodeId.slice(0, idx),
    rawId: nodeId.slice(idx + 1),
  };
}

export default function GraphExplorerPage({ user, onBack }) {
  const canViewGraph = hasPermission(user, PERMISSION_KEYS.GRAPH_READ);
  const canFilterByRole =
    user?.role === ROLES.ADMIN || user?.role === ROLES.MANAGER;
  const canFilterByStatus = user?.role !== ROLES.EMPLOYEE;

  const canvasRef = useRef(null);
  const expansionAdditionsRef = useRef(new Map());
  const graphNodesRef = useRef([]);
  const [collapsibleNodes, setCollapsibleNodes] = useState(() => new Set());

  const [graphData, setGraphData] = useState({
    nodes: [],
    edges: [],
    meta: null,
  });
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [lastExpandedAnchorId, setLastExpandedAnchorId] = useState(null);

  const [searchInput, setSearchInput] = useState('');
  const [jobTitleInput, setJobTitleInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [debouncedJobTitle, setDebouncedJobTitle] = useState('');

  const [selectedTypes, setSelectedTypes] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');

  const [filterOptions, setFilterOptions] = useState({
    departments: [],
    teams: [],
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unauthorized, setUnauthorized] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  const [details, setDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [expandingNodeId, setExpandingNodeId] = useState('');
  const [expandedNodes, setExpandedNodes] = useState(() => new Set());

  useEffect(() => {
    graphNodesRef.current = graphData.nodes;
  }, [graphData.nodes]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    graphNodesRef.current = graphData.nodes;
  }, [graphData.nodes]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedJobTitle(jobTitleInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [jobTitleInput]);

  useEffect(() => {
    if (!canViewGraph) return undefined;
    let active = true;
    Promise.all([
      fetchDepartments({ limit: 50 }),
      fetchTeams({ limit: 50 }),
    ])
      .then(([deptRes, teamRes]) => {
        if (!active) return;
        setFilterOptions({
          departments: deptRes?.data || [],
          teams: teamRes?.data || [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canViewGraph]);

  useEffect(() => {
    if (!canViewGraph) {
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    fetchOrgGraphOverview(
      {
        search: debouncedSearch,
        entity_types: selectedTypes,
        department_id: departmentId,
        team_id: teamId,
        job_title: debouncedJobTitle,
        role: roleFilter,
        status: statusFilter,
      },
      { signal: controller.signal }
    )
      .then((res) => {
        if (!active) return;
        const payload = res?.data || {};
        expansionAdditionsRef.current.clear();
        setCollapsibleNodes(new Set());
        setExpandedNodes(new Set());
        setLastExpandedAnchorId(null);
        setGraphData({
          nodes: payload.nodes || [],
          edges: payload.edges || [],
          meta: payload.meta || null,
        });
        setLayoutVersion((v) => v + 1);
        setUnauthorized(false);
        setError('');
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        if (err?.status === 403) {
          setUnauthorized(true);
          setError(
            err.message || 'You do not have permission to view this graph.'
          );
        } else {
          setUnauthorized(false);
          setError(
            err.message || 'Failed to load agency organization graph.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    canViewGraph,
    debouncedSearch,
    selectedTypes,
    departmentId,
    teamId,
    debouncedJobTitle,
    roleFilter,
    statusFilter,
    reloadTick,
  ]);

  const runNodeExpansion = useCallback(
    async (nodeId) => {
      const { entityType, rawId } = parseTypedId(nodeId);
      setExpandingNodeId(nodeId);
      setDetailsError('');
      try {
        let res;
        if (entityType === 'department') {
          res = await expandOrgDepartment(rawId, { status: statusFilter });
        } else if (entityType === 'team') {
          res = await expandOrgTeam(rawId, { status: statusFilter });
        } else if (entityType === 'employee') {
          res = await expandOrgEmployee(rawId, { status: statusFilter });
        } else {
          res = await fetchGraphNodeNeighbors(nodeId, { depth: 1 });
        }

        const payload = res?.data || {};
        const knownNodeIds = new Set(graphNodesRef.current.map((n) => n.id));
        const newlyAdded = (payload.nodes || [])
          .map((n) => n.id)
          .filter((id) => !knownNodeIds.has(id));
        setLastExpandedAnchorId(nodeId);
        setGraphData((prev) => {
          const merged = mergeGraphElements(
            prev.nodes,
            prev.edges,
            payload.nodes,
            payload.edges
          );
          if (merged.addedNodeIds.length > 0) {
            const existingAdded =
              expansionAdditionsRef.current.get(nodeId) || [];
            expansionAdditionsRef.current.set(
              nodeId,
              Array.from(new Set([...existingAdded, ...merged.addedNodeIds]))
            );
          }
          return {
            nodes: merged.nodes,
            edges: merged.edges,
            meta: payload.meta
              ? {
                  ...(prev.meta || {}),
                  truncated: Boolean(payload.meta.truncated),
                }
              : prev.meta,
          };
        });
        if (newlyAdded.length > 0) {
          setCollapsibleNodes((prev) => {
            const next = new Set(prev);
            next.add(nodeId);
            return next;
          });
        }
        setExpandedNodes((prev) => {
          const next = new Set(prev);
          next.add(nodeId);
          return next;
        });
      } catch (err) {
        setDetailsError(
          err.message || 'Failed to expand organization node.'
        );
      } finally {
        setExpandingNodeId('');
      }
    },
    [statusFilter]
  );

  const handleSelectNode = useCallback(
    async (nodeId, { autoExpand = true } = {}) => {
      setSelectedNodeId(nodeId);
      setSidePanelOpen(true);
      setDetailsLoading(true);
      setDetailsError('');

      const shouldAutoExpand =
        autoExpand &&
        !expandedNodes.has(nodeId) &&
        parseTypedId(nodeId).entityType !== 'agency';

      const detailPromise = fetchGraphNodeDetails(nodeId)
        .then((res) => {
          setDetails(res?.data?.details || null);
        })
        .catch((err) => {
          setDetails(null);
          setDetailsError(err.message || 'Failed to load node details.');
        })
        .finally(() => {
          setDetailsLoading(false);
        });

      if (shouldAutoExpand) {
        await Promise.all([detailPromise, runNodeExpansion(nodeId)]);
      } else {
        await detailPromise;
      }
    },
    [expandedNodes, runNodeExpansion]
  );

  const handleCollapseNode = useCallback((nodeId) => {
    const addedIds = expansionAdditionsRef.current.get(nodeId);
    if (!addedIds || addedIds.length === 0) {
      setExpandedNodes((prev) => {
        const next = new Set(prev);
        next.delete(nodeId);
        return next;
      });
      return;
    }

    const removeSet = new Set(addedIds);
    expansionAdditionsRef.current.delete(nodeId);
    setCollapsibleNodes((prev) => {
      const next = new Set(prev);
      next.delete(nodeId);
      return next;
    });

    setGraphData((prev) => {
      const remainingNodes = prev.nodes.filter((n) => !removeSet.has(n.id));
      const validIds = new Set(remainingNodes.map((n) => n.id));
      const remainingEdges = prev.edges.filter(
        (e) => validIds.has(e.source) && validIds.has(e.target)
      );
      return {
        ...prev,
        nodes: remainingNodes,
        edges: remainingEdges,
      };
    });

    setExpandedNodes((prev) => {
      const next = new Set(prev);
      next.delete(nodeId);
      return next;
    });
  }, []);

  const handleToggleType = useCallback((typeValue) => {
    setLoading(true);
    setError('');
    setSelectedNodeId(null);
    setDetails(null);
    setSidePanelOpen(false);
    setSelectedTypes((prev) =>
      prev.includes(typeValue)
        ? prev.filter((item) => item !== typeValue)
        : [...prev, typeValue]
    );
  }, []);

  const handleReset = useCallback(() => {
    setLoading(true);
    setError('');
    setSearchInput('');
    setJobTitleInput('');
    setDebouncedSearch('');
    setDebouncedJobTitle('');
    setSelectedTypes([]);
    setDepartmentId('');
    setTeamId('');
    setRoleFilter('');
    setStatusFilter('ACTIVE');
    setSelectedNodeId(null);
    setDetails(null);
    setDetailsError('');
    setSidePanelOpen(false);
    setReloadTick((t) => t + 1);
  }, []);

  const selectedNode = useMemo(
    () => graphData.nodes.find((n) => n.id === selectedNodeId) || null,
    [graphData.nodes, selectedNodeId]
  );

  if (!canViewGraph || unauthorized) {
    return (
      <section className="page-section">
        <div className="state-box" role="alert">
          <h2>403 — Unauthorized</h2>
          <p>
            {error ||
              'You do not have permission to access the Organization Graph.'}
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
            Organization Graph: explore departments, teams, members, and reporting lines progressively.
          </p>
        </div>
        <div className="card-actions">
          {expandingNodeId && (
            <span className="badge badge-todo" aria-live="polite">
              Expanding {expandingNodeId}...
            </span>
          )}
          <span className="badge badge-neutral">
            {graphData.nodes.length} nodes • {graphData.edges.length} edges
          </span>
        </div>
      </div>

      <GraphToolbar
        search={searchInput}
        selectedTypes={selectedTypes}
        departmentId={departmentId}
        teamId={teamId}
        jobTitle={jobTitleInput}
        role={roleFilter}
        status={statusFilter}
        departments={filterOptions.departments}
        teams={filterOptions.teams}
        canFilterByRole={canFilterByRole}
        canFilterByStatus={canFilterByStatus}
        onSearchChange={(val) => {
          setLoading(true);
          setSearchInput(val);
        }}
        onToggleType={handleToggleType}
        onDepartmentChange={(val) => {
          setLoading(true);
          setDepartmentId(val);
          if (val) setTeamId('');
        }}
        onTeamChange={(val) => {
          setLoading(true);
          setTeamId(val);
        }}
        onJobTitleChange={(val) => {
          setLoading(true);
          setJobTitleInput(val);
        }}
        onRoleChange={(val) => {
          setLoading(true);
          setRoleFilter(val);
        }}
        onStatusChange={(val) => {
          setLoading(true);
          setStatusFilter(val);
        }}
        onReset={handleReset}
        onZoomIn={() => canvasRef.current?.zoomIn()}
        onZoomOut={() => canvasRef.current?.zoomOut()}
        onFitView={() => canvasRef.current?.fit()}
        loading={loading}
      />

      {graphData.meta?.truncated && (
        <div className="analytics-definition-note">
          <strong>Bounded Organization View:</strong> Results reached the safety limit of{' '}
          {graphData.meta.limits?.maxNodes || 40} nodes /{' '}
          {graphData.meta.limits?.maxEdges || 80} edges. Narrow your search filters or expand individual teams cleanly.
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
          Loading organization graph...
        </div>
      ) : graphData.nodes.length === 0 ? (
        <div className="state-box">
          No organization entities match your current filters or permissions.
        </div>
      ) : (
        <div className="graph-explorer-layout">
          <div className="graph-main-column">
            <GraphCanvas
              ref={canvasRef}
              nodes={graphData.nodes}
              edges={graphData.edges}
              layoutVersion={layoutVersion}
              lastExpandedAnchorId={lastExpandedAnchorId}
              selectedNodeId={selectedNodeId}
              onSelectNode={(nodeId) => handleSelectNode(nodeId)}
            />

            <div className="inline-form-card graph-node-index">
              <div className="overview-panel-header">
                <h3>Visible Organization Entities ({graphData.nodes.length})</h3>
                <span className="muted">
                  Click any entity to inspect details and expand connections
                </span>
              </div>
              <div className="graph-node-chips">
                {graphData.nodes.map((n) => (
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

          {sidePanelOpen ? (
            <GraphDetailPanel
              selectedNode={selectedNode}
              details={details}
              detailsLoading={detailsLoading}
              detailsError={detailsError}
              expanding={expandingNodeId === selectedNodeId}
              isExpanded={Boolean(
                selectedNodeId && expandedNodes.has(selectedNodeId)
              )}
              canCollapse={Boolean(
                selectedNodeId && collapsibleNodes.has(selectedNodeId)
              )}
              onExpandNode={runNodeExpansion}
              onCollapseNode={handleCollapseNode}
              onSelectNode={(targetId) =>
                handleSelectNode(targetId, { autoExpand: false })
              }
              onClose={() => setSidePanelOpen(false)}
            />
          ) : (
            <aside
              className="inline-form-card graph-detail-panel"
              aria-label="Entity detail panel"
            >
              <h3>Organization Inspector</h3>
              <p className="muted">
                {selectedNode
                  ? `Selected: ${selectedNode.label}. Click the node again to reopen its details.`
                  : 'Click any agency, department, team, or employee node to inspect its details and expand connected relationships.'}
              </p>
              {selectedNode && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setSidePanelOpen(true)}
                >
                  Open Details
                </button>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
