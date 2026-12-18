import { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import cytoscape from 'cytoscape';

const NODE_COLORS = {
  agency: '#1d4ed8',
  department: '#7c3aed',
  team: '#0891b2',
  client: '#059669',
  employee: '#d97706',
  task: '#475569',
};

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
      'text-max-width': '110px',
      width: 30,
      height: 30,
      'border-width': 2,
      'border-color': '#ffffff',
    },
  },
  {
    selector: 'node[entityType="agency"]',
    style: {
      width: 40,
      height: 40,
    },
  },
  {
    selector: 'node.selected',
    style: {
      'border-color': '#0f172a',
      'border-width': 3.5,
      'overlay-opacity': 0.12,
      'overlay-color': '#2563eb',
    },
  },
  {
    selector: 'edge',
    style: {
      width: 1.6,
      'line-color': '#94a3b8',
      'target-arrow-color': '#94a3b8',
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      'arrow-scale': 0.85,
      label: 'data(label)',
      'font-size': '9px',
      color: '#64748b',
      'text-rotation': 'autorotate',
    },
  },
];

function buildElements(nodes = [], edges = []) {
  const cyNodes = nodes.map((n) => ({
    data: {
      id: n.id,
      label: n.label,
      entityType: n.entityType,
      color: NODE_COLORS[n.entityType] || '#64748b',
    },
  }));
  const cyEdges = edges.map((e) => ({
    data: {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label || e.relationshipType,
      relationshipType: e.relationshipType,
    },
  }));
  return [...cyNodes, ...cyEdges];
}

const GraphCanvas = forwardRef(function GraphCanvas(
  { nodes, edges, selectedNodeId, onSelectNode },
  ref
) {
  const containerRef = useRef(null);
  const cyRef = useRef(null);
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
      const elements = buildElements(nodes, edges);
      cyInstance = cytoscape({
        container,
        elements,
        style: GRAPH_STYLES,
        layout: {
          name: 'breadthfirst',
          directed: true,
          animate: false,
          padding: 28,
          spacingFactor: 1.25,
        },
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
    };
  }, [nodes, edges]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.nodes().removeClass('selected');
    if (selectedNodeId) {
      cy.$id(selectedNodeId).addClass('selected');
    }
  }, [selectedNodeId]);

  return (
    <div className="graph-canvas-wrapper">
      <div
        ref={containerRef}
        className="graph-canvas-surface"
        data-testid="graph-canvas"
        aria-label="Agency relationship graph canvas"
      />
      <div className="graph-legend" aria-label="Node legend">
        {Object.entries(NODE_COLORS).map(([type, hex]) => (
          <span key={type} className="graph-legend-item">
            <span className="graph-legend-dot" style={{ backgroundColor: hex }} />
            {type}
          </span>
        ))}
      </div>
    </div>
  );
});

export default GraphCanvas;
