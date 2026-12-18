import { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import cytoscape from 'cytoscape';

const NODE_COLORS = {
  agency: '#1d4ed8',
  department: '#7c3aed',
  team: '#0891b2',
  employee: '#d97706',
};

const EDGE_LEGEND = [
  { type: 'contains_department', label: 'Contains Dept', style: 'solid', color: '#64748b' },
  { type: 'contains_team', label: 'Contains Team', style: 'solid', color: '#8b5cf6' },
  { type: 'belongs_to_team', label: 'Belongs to Team', style: 'solid', color: '#0891b2' },
  { type: 'manages_team', label: 'Manages Team', style: 'dashed', color: '#1d4ed8' },
  { type: 'reports_to', label: 'Reports To', style: 'dotted', color: '#d97706' },
];

const GRAPH_STYLES = [
  {
    selector: 'node',
    style: {
      label: 'data(label)',
      'background-color': 'data(color)',
      color: '#0f172a',
      'font-size': '11px',
      'font-weight': 600,
      'text-valign': 'bottom',
      'text-margin-y': 6,
      'text-wrap': 'ellipsis',
      'text-max-width': '115px',
      width: 30,
      height: 30,
      'border-width': 2,
      'border-color': '#ffffff',
    },
  },
  {
    selector: 'node[entityType="agency"]',
    style: {
      shape: 'round-hexagon',
      width: 42,
      height: 42,
    },
  },
  {
    selector: 'node[entityType="department"]',
    style: {
      shape: 'round-rectangle',
      width: 36,
      height: 32,
    },
  },
  {
    selector: 'node[entityType="team"]',
    style: {
      shape: 'diamond',
      width: 34,
      height: 34,
    },
  },
  {
    selector: 'node[entityType="employee"]',
    style: {
      shape: 'ellipse',
      width: 30,
      height: 30,
    },
  },
  {
    selector: 'edge',
    style: {
      width: 1.7,
      'line-color': '#64748b',
      'target-arrow-color': '#64748b',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      'arrow-scale': 0.85,
      label: 'data(label)',
      'font-size': '9px',
      color: '#475569',
      'text-rotation': 'autorotate',
    },
  },
  {
    selector: 'edge[relationshipType="contains_department"]',
    style: {
      'line-color': '#64748b',
      'target-arrow-color': '#64748b',
    },
  },
  {
    selector: 'edge[relationshipType="contains_team"]',
    style: {
      'line-color': '#8b5cf6',
      'target-arrow-color': '#8b5cf6',
    },
  },
  {
    selector: 'edge[relationshipType="belongs_to_team"]',
    style: {
      'line-color': '#0891b2',
      'target-arrow-color': '#0891b2',
      'target-arrow-shape': 'circle',
      width: 1.8,
    },
  },
  {
    selector: 'edge[relationshipType="manages_team"]',
    style: {
      'line-color': '#1d4ed8',
      'target-arrow-color': '#1d4ed8',
      'line-style': 'dashed',
      'target-arrow-shape': 'diamond',
      width: 2.2,
    },
  },
  {
    selector: 'edge[relationshipType="reports_to"]',
    style: {
      'line-color': '#d97706',
      'target-arrow-color': '#d97706',
      'line-style': 'dotted',
      'target-arrow-shape': 'vee',
      'control-point-step-size': 42,
      width: 2,
    },
  },
  {
    selector: 'node.dimmed, edge.dimmed',
    style: {
      opacity: 0.28,
    },
  },
  {
    selector: 'node.connected',
    style: {
      opacity: 1,
      'border-color': '#2563eb',
      'border-width': 2.5,
    },
  },
  {
    selector: 'edge.connected',
    style: {
      opacity: 1,
      width: 2.6,
    },
  },
  {
    selector: 'node.selected',
    style: {
      opacity: 1,
      'border-color': '#0f172a',
      'border-width': 3.5,
      'overlay-opacity': 0.14,
      'overlay-color': '#2563eb',
    },
  },
];

function toCyNode(n, position = undefined) {
  return {
    group: 'nodes',
    data: {
      id: n.id,
      label: n.label,
      entityType: n.entityType,
      color: NODE_COLORS[n.entityType] || '#64748b',
    },
    ...(position ? { position } : {}),
  };
}

function toCyEdge(e) {
  return {
    group: 'edges',
    data: {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label || e.relationshipType,
      relationshipType: e.relationshipType,
    },
  };
}

function applySelectionHighlight(cy, selectedNodeId) {
  if (!cy) return;
  cy.elements().removeClass('selected connected dimmed');
  if (!selectedNodeId) return;
  const target = cy.getElementById(selectedNodeId);
  if (!target || target.length === 0) return;
  cy.elements().addClass('dimmed');
  const neighborhood = target.closedNeighborhood();
  neighborhood.removeClass('dimmed');
  neighborhood.edges().addClass('connected');
  neighborhood.nodes().not(target).addClass('connected');
  target.addClass('selected');
}

const GraphCanvas = forwardRef(function GraphCanvas(
  { nodes, edges, layoutVersion, lastExpandedAnchorId, selectedNodeId, onSelectNode },
  ref
) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const activeLayoutVersionRef = useRef(-1);
  const onSelectRef = useRef(onSelectNode);

  useEffect(() => {
    onSelectRef.current = onSelectNode;
  }, [onSelectNode]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.zoom({
        level: Math.min(2.5, cy.zoom() * 1.25),
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      });
    },
    zoomOut: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.zoom({
        level: Math.max(0.25, cy.zoom() * 0.8),
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      });
    },
    fit: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.fit(undefined, 28);
    },
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let cyInstance;
    try {
      cyInstance = cytoscape({
        container,
        elements: [],
        style: GRAPH_STYLES,
        minZoom: 0.25,
        maxZoom: 2.5,
        wheelSensitivity: 0.2,
      });
      cyInstance.on('tap', 'node', (evt) => {
        const nodeId = evt.target.id();
        onSelectRef.current?.(nodeId);
      });
      cyRef.current = cyInstance;
    } catch {
      cyRef.current = null;
    }

    return () => {
      if (cyInstance) {
        cyInstance.destroy();
      }
      cyRef.current = null;
      activeLayoutVersionRef.current = -1;
    };
  }, []);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    const isFreshReset = activeLayoutVersionRef.current !== layoutVersion;

    if (isFreshReset) {
      activeLayoutVersionRef.current = layoutVersion;
      cy.elements().remove();
      const elements = [
        ...nodes.map((n) => toCyNode(n)),
        ...edges.map((e) => toCyEdge(e)),
      ];
      if (elements.length > 0) {
        cy.add(elements);
        const treeEdges = cy.edges(
          '[relationshipType != "reports_to"]'
        );
        const agencyRoot = cy.nodes('[entityType="agency"]');
        const layoutTarget =
          treeEdges.length > 0 ? cy.nodes().union(treeEdges) : cy.elements();
        layoutTarget
          .layout({
            name: 'breadthfirst',
            directed: true,
            animate: false,
            padding: 28,
            spacingFactor: 1.25,
            ...(agencyRoot.length > 0 ? { roots: agencyRoot } : {}),
          })
          .run();
        cy.fit(undefined, 28);
      }
    } else {
      const nextNodeIds = new Set(nodes.map((n) => n.id));
      const nextEdgeIds = new Set(edges.map((e) => e.id));

      cy.edges().forEach((el) => {
        if (!nextEdgeIds.has(el.id())) {
          el.remove();
        }
      });
      cy.nodes().forEach((el) => {
        if (!nextNodeIds.has(el.id())) {
          el.remove();
        }
      });

      const anchorEl = lastExpandedAnchorId
        ? cy.getElementById(lastExpandedAnchorId)
        : null;
      const anchorPos =
        anchorEl && anchorEl.length > 0
          ? anchorEl.position()
          : { x: cy.width() / 2, y: cy.height() / 2 };

      const newNodes = nodes.filter((n) => cy.getElementById(n.id).length === 0);
      const addedElements = [];

      newNodes.forEach((n, index) => {
        const angle = (index / Math.max(1, newNodes.length)) * Math.PI * 1.4 - Math.PI * 0.2;
        const radius = 115 + Math.floor(index / 6) * 65;
        addedElements.push(
          toCyNode(n, {
            x: anchorPos.x + Math.cos(angle) * radius,
            y: anchorPos.y + Math.sin(angle) * radius + 45,
          })
        );
      });

      for (const e of edges) {
        if (cy.getElementById(e.id).length === 0) {
          addedElements.push(toCyEdge(e));
        }
      }

      if (addedElements.length > 0) {
        cy.add(addedElements);
      }
    }

    applySelectionHighlight(cy, selectedNodeId);
  }, [nodes, edges, layoutVersion, lastExpandedAnchorId, selectedNodeId]);

  useEffect(() => {
    applySelectionHighlight(cyRef.current, selectedNodeId);
  }, [selectedNodeId]);

  return (
    <div className="graph-canvas-wrapper">
      <div
        ref={containerRef}
        className="graph-canvas-surface"
        data-testid="graph-canvas"
        aria-label="Organization relationship graph canvas"
      />
      <div className="graph-legend" aria-label="Graph legend">
        {Object.entries(NODE_COLORS).map(([type, hex]) => (
          <span key={type} className="graph-legend-item">
            <span className="graph-legend-dot" style={{ backgroundColor: hex }} />
            {type}
          </span>
        ))}
        {EDGE_LEGEND.map((edge) => (
          <span key={edge.type} className="graph-legend-item">
            <span
              className={`graph-legend-line graph-legend-line-${edge.style}`}
              style={{ borderColor: edge.color }}
            />
            {edge.label}
          </span>
        ))}
      </div>
    </div>
  );
});

export default GraphCanvas;
