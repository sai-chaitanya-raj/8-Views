function renderNodeLinkButtons(items, emptyText, onSelectNode) {
  if (!Array.isArray(items) || items.length === 0) {
    return <span className="muted">{emptyText}</span>;
  }
  return (
    <div className="graph-inline-links">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="graph-link-pill"
          onClick={() => onSelectNode?.(item.id)}
        >
          {item.name}
          {item.jobTitle ? ` (${item.jobTitle})` : ''}
        </button>
      ))}
    </div>
  );
}

export default function GraphDetailPanel({
  selectedNode,
  details,
  detailsLoading,
  detailsError,
  expanding,
  isExpanded,
  canCollapse,
  onExpandNode,
  onCollapseNode,
  onSelectNode,
  onClose,
}) {
  if (!selectedNode) {
    return (
      <aside
        className="inline-form-card graph-detail-panel"
        aria-label="Entity detail panel"
      >
        <h3>Organization Inspector</h3>
        <p className="muted">
          Click any agency, department, team, or employee node to inspect its details and expand connected relationships.
        </p>
      </aside>
    );
  }

  return (
    <aside
      className="inline-form-card graph-detail-panel"
      aria-label="Entity detail panel"
    >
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
          onClick={() => onExpandNode(selectedNode.id)}
          disabled={expanding}
        >
          {expanding
            ? 'Expanding...'
            : isExpanded
            ? 'Refresh Expansion'
            : 'Expand Connections'}
        </button>
        {canCollapse && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => onCollapseNode(selectedNode.id)}
            disabled={expanding}
          >
            Collapse Branch
          </button>
        )}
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

      {!detailsLoading && !detailsError && details?.type === 'agency' && (
        <dl className="graph-detail-list">
          <div className="graph-detail-row">
            <dt>Agency</dt>
            <dd>{details.name}</dd>
          </div>
          <div className="graph-detail-row">
            <dt>Departments</dt>
            <dd>{details.departmentCount}</dd>
          </div>
          <div className="graph-detail-row">
            <dt>Teams</dt>
            <dd>{details.teamCount}</dd>
          </div>
          <div className="graph-detail-row">
            <dt>Visible Employees</dt>
            <dd>{details.visibleEmployeeCount}</dd>
          </div>
        </dl>
      )}

      {!detailsLoading && !detailsError && details?.type === 'department' && (
        <div className="graph-detail-sections">
          {details.description && (
            <p className="org-description">{details.description}</p>
          )}
          <dl className="graph-detail-list">
            <div className="graph-detail-row">
              <dt>Status</dt>
              <dd>{details.status}</dd>
            </div>
            <div className="graph-detail-row">
              <dt>Relevant Employees</dt>
              <dd>{details.relevantEmployeeCount}</dd>
            </div>
          </dl>
          <div className="graph-detail-group">
            <strong>Teams ({details.teams?.length || 0})</strong>
            {renderNodeLinkButtons(details.teams, 'No teams in scope.', onSelectNode)}
          </div>
        </div>
      )}

      {!detailsLoading && !detailsError && details?.type === 'team' && (
        <div className="graph-detail-sections">
          {details.description && (
            <p className="org-description">{details.description}</p>
          )}
          <dl className="graph-detail-list">
            <div className="graph-detail-row">
              <dt>Department</dt>
              <dd>{details.department?.name || 'None'}</dd>
            </div>
            <div className="graph-detail-row">
              <dt>Relevant Members</dt>
              <dd>{details.relevantMemberCount}</dd>
            </div>
          </dl>
          <div className="graph-detail-group">
            <strong>Team Managers ({details.managers?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.managers,
              'No managers assigned.',
              onSelectNode
            )}
          </div>
          <div className="graph-detail-group">
            <strong>Members ({details.members?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.members,
              'No active members.',
              onSelectNode
            )}
          </div>
        </div>
      )}

      {!detailsLoading && !detailsError && details?.type === 'employee' && (
        <div className="graph-detail-sections">
          <dl className="graph-detail-list">
            {details.jobTitle && (
              <div className="graph-detail-row">
                <dt>Job Title</dt>
                <dd>{details.jobTitle}</dd>
              </div>
            )}
            {details.role && (
              <div className="graph-detail-row">
                <dt>Agency Role</dt>
                <dd>{details.role}</dd>
              </div>
            )}
            <div className="graph-detail-row">
              <dt>Status</dt>
              <dd>{details.status}</dd>
            </div>
            <div className="graph-detail-row">
              <dt>Reporting Manager</dt>
              <dd>
                {details.reportingManager ? (
                  <button
                    type="button"
                    className="graph-link-pill"
                    onClick={() => onSelectNode?.(details.reportingManager.id)}
                  >
                    {details.reportingManager.name}
                  </button>
                ) : (
                  'None'
                )}
              </dd>
            </div>
          </dl>

          <div className="graph-detail-group">
            <strong>Departments ({details.departments?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.departments,
              'No department assignments.',
              onSelectNode
            )}
          </div>
          <div className="graph-detail-group">
            <strong>Team Memberships ({details.teams?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.teams,
              'No active team memberships.',
              onSelectNode
            )}
          </div>
          <div className="graph-detail-group">
            <strong>Teams Managed ({details.teamsManaged?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.teamsManaged,
              'Does not manage any teams.',
              onSelectNode
            )}
          </div>
          <div className="graph-detail-group">
            <strong>Direct Reports ({details.directReports?.length || 0})</strong>
            {renderNodeLinkButtons(
              details.directReports,
              'No direct reports.',
              onSelectNode
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
