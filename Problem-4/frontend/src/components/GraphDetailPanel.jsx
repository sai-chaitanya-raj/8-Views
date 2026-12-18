export default function GraphDetailPanel({
  selectedNode,
  details,
  detailsLoading,
  detailsError,
  expanding,
  onExpandNeighbors,
  onClose,
}) {
  if (!selectedNode) {
    return (
      <aside className="inline-form-card graph-detail-panel" aria-label="Entity detail panel">
        <h3>Node Inspector</h3>
        <p className="muted">
          Click any node in the graph to inspect its foundation details or expand connected relationships.
        </p>
      </aside>
    );
  }

  return (
    <aside className="inline-form-card graph-detail-panel" aria-label="Entity detail panel">
      <div className="overview-panel-header">
        <div>
          <span className={`badge badge-graph-${selectedNode.entityType}`}>
            {selectedNode.entityType}
          </span>
          <h3 className="graph-detail-title">{selectedNode.label}</h3>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={onClose}
          aria-label="Close detail panel"
        >
          Close
        </button>
      </div>

      <p className="muted graph-detail-id">ID: {selectedNode.id}</p>

      <div className="graph-detail-actions">
        <button
          type="button"
          className="btn-primary btn-sm"
          onClick={() => onExpandNeighbors(selectedNode.id)}
          disabled={expanding}
        >
          {expanding ? 'Expanding...' : 'Expand Connected Nodes'}
        </button>
      </div>

      {detailsLoading && (
        <div className="state-box" aria-live="polite">
          Loading node details...
        </div>
      )}

      {detailsError && (
        <div className="alert alert-error" role="alert">
          <span>{detailsError}</span>
        </div>
      )}

      {!detailsLoading && !detailsError && details && (
        <dl className="graph-detail-list">
          {Object.entries(details)
            .filter(([key, val]) => key !== 'type' && val !== null && val !== undefined)
            .map(([key, val]) => (
              <div key={key} className="graph-detail-row">
                <dt>{key.replace(/([A-Z])/g, ' $1')}</dt>
                <dd>{Array.isArray(val) ? (val.length ? val.join(', ') : 'None') : String(val)}</dd>
              </div>
            ))}
        </dl>
      )}
    </aside>
  );
}
