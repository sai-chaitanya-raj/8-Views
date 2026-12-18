export function DistributionBarChart({
  title,
  items,
  labelKey = 'label',
  countKey = 'count',
  colorMap = {},
  emptyMessage = 'No tasks match the current filters.',
}) {
  const safeItems = Array.isArray(items) ? items : [];
  const total = safeItems.reduce((sum, item) => sum + Number(item[countKey] || 0), 0);
  const maxVal = Math.max(
    1,
    ...safeItems.map((item) => Number(item[countKey] || 0))
  );

  return (
    <div className="inline-form-card analytics-chart-card">
      <div className="overview-panel-header">
        <h3>{title}</h3>
        <span className="muted analytics-chart-total">{total} total</span>
      </div>

      {total === 0 ? (
        <p className="muted">{emptyMessage}</p>
      ) : (
        <div className="analytics-bars" role="list" aria-label={title}>
          {safeItems.map((item, idx) => {
            const count = Number(item[countKey] || 0);
            const pctOfTotal =
              total === 0 ? 0 : Number(((count / total) * 100).toFixed(1));
            const widthPct = Math.round((count / maxVal) * 100);
            const toneKey = item.status || item.priority || item.key || idx;
            const fillColor = colorMap[toneKey] || '#2563eb';
            return (
              <div key={String(toneKey)} className="analytics-bar-row" role="listitem">
                <div className="analytics-bar-meta">
                  <span className="analytics-bar-label">{item[labelKey]}</span>
                  <span className="analytics-bar-value">
                    <strong>{count}</strong> ({pctOfTotal}%)
                  </span>
                </div>
                <div className="analytics-bar-track" aria-hidden="true">
                  <div
                    className="analytics-bar-fill"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: fillColor,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AnalyticsTaskListCard({
  title,
  taskPage,
  emptyMessage = 'No tasks in this list.',
  onPageChange = null,
}) {
  const items = taskPage?.items || [];
  const pagination = taskPage?.pagination;

  return (
    <div className="inline-form-card analytics-chart-card">
      <div className="overview-panel-header">
        <h3>
          {title} ({pagination ? pagination.total : items.length})
        </h3>
      </div>

      {items.length === 0 ? (
        <p className="muted">{emptyMessage}</p>
      ) : (
        <>
          <div className="analytics-task-list">
            {items.map((task) => (
              <div key={task.id} className="analytics-task-row">
                <div className="analytics-task-main">
                  <div className="client-title-row">
                    <strong>{task.title}</strong>
                    <span className={`badge badge-${task.status}`}>
                      {task.status.replace('_', ' ')}
                    </span>
                    <span className={`badge badge-priority-${task.priority}`}>
                      {task.priority}
                    </span>
                  </div>
                  <div className="task-meta">
                    {task.client?.name && <span>Client: {task.client.name}</span>}
                    <span>
                      Assignee: {task.assignee?.name || 'Unassigned'}
                    </span>
                    <span>
                      Due: {task.due_date || 'No due date'}
                    </span>
                    {task.teams?.length > 0 && (
                      <span>
                        Teams: {task.teams.map((tm) => tm.name).join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {onPageChange && pagination && pagination.totalPages > 1 && (
            <div className="pagination">
              <span className="muted">
                Page {pagination.page} of {pagination.totalPages} (
                {pagination.total} total)
              </span>
              <div className="pagination-buttons">
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!pagination.hasPrev}
                  onClick={() => onPageChange(pagination.page - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={!pagination.hasNext}
                  onClick={() => onPageChange(pagination.page + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
