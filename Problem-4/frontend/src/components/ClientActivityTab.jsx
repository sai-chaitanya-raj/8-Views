import { useState, useEffect, useCallback } from 'react';
import { fetchClientActivity } from '../api/workspaceApi';

const PAGE_SIZE = 15;

const CATEGORIES = [
  { key: 'all', label: 'All Activity' },
  { key: 'client', label: 'Client' },
  { key: 'task', label: 'Tasks' },
  { key: 'note', label: 'Notes' },
];

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const formatActionLabel = (action) =>
  String(action || '')
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

function ActivityMetadataPills({ metadata }) {
  if (!metadata || typeof metadata !== 'object') return null;

  const pills = [];
  if (metadata.previousStatus !== undefined && metadata.newStatus !== undefined) {
    pills.push(`Status: ${metadata.previousStatus} → ${metadata.newStatus}`);
  }
  if (metadata.newAssignee !== undefined) {
    pills.push(
      `Assignee: ${metadata.previousAssignee || 'Unassigned'} → ${metadata.newAssignee}`
    );
  }
  if (
    metadata.previousPriority !== undefined &&
    metadata.newPriority !== undefined
  ) {
    pills.push(
      `Priority: ${metadata.previousPriority} → ${metadata.newPriority}`
    );
  }
  if (metadata.newDueDate !== undefined) {
    pills.push(
      `Due Date: ${metadata.previousDueDate || 'None'} → ${metadata.newDueDate || 'None'}`
    );
  }
  if (metadata.notePreview) {
    pills.push(`"${metadata.notePreview}"`);
  }

  if (pills.length === 0) return null;

  return (
    <div className="activity-meta-pills">
      {pills.map((label, idx) => (
        <span key={idx} className="activity-meta-pill">
          {label}
        </span>
      ))}
    </div>
  );
}

export default function ClientActivityTab({ clientId }) {
  const [category, setCategory] = useState('all');
  const [activities, setActivities] = useState([]);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: PAGE_SIZE,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchClientActivity(
      clientId,
      { category, page: 1, limit: PAGE_SIZE },
      { signal: controller.signal }
    )
      .then((res) => {
        if (!active) return;
        setActivities(res.data || []);
        if (res.pagination) {
          setPagination(res.pagination);
        }
        setError('');
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setActivities([]);
        setError(err.message || 'Failed to load activity timeline.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [clientId, category, reloadTick]);

  const handleCategoryChange = (nextCat) => {
    if (nextCat === category) return;
    setLoading(true);
    setError('');
    setCategory(nextCat);
  };

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  const handleLoadMore = async () => {
    if (!pagination.hasNext || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const nextPage = pagination.page + 1;
      const res = await fetchClientActivity(clientId, {
        category,
        page: nextPage,
        limit: PAGE_SIZE,
      });
      setActivities((prev) => [...prev, ...(res.data || [])]);
      if (res.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      setError(err.message || 'Failed to load more activity.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="workspace-tab-panel">
      <div className="toolbar notes-toolbar">
        <div
          className="activity-category-group"
          role="group"
          aria-label="Filter activity by category"
        >
          {CATEGORIES.map((item) => (
            <button
              key={item.key}
              type="button"
              className={
                category === item.key ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'
              }
              onClick={() => handleCategoryChange(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={handleRefresh}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleRefresh}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading activity timeline...
        </div>
      ) : activities.length === 0 ? (
        <div className="state-box">
          <p>
            {category === 'all'
              ? 'No activity recorded for this client yet.'
              : `No ${category} activity recorded for this client yet.`}
          </p>
        </div>
      ) : (
        <>
          <ol className="activity-timeline" aria-label="Client activity timeline">
            {activities.map((entry) => (
              <li key={entry.id} className="activity-item">
                <span
                  className={`activity-dot activity-dot-${entry.category}`}
                  aria-hidden="true"
                />
                <div className="activity-card">
                  <div className="activity-card-header">
                    <div className="activity-badges">
                      <span
                        className={`badge activity-cat-${entry.category}`}
                      >
                        {entry.category}
                      </span>
                      <span className="badge badge-todo">
                        {formatActionLabel(entry.action)}
                      </span>
                    </div>
                    <span className="activity-time">
                      {formatDateTime(entry.created_at)}
                    </span>
                  </div>
                  <p className="activity-description">{entry.description}</p>
                  <ActivityMetadataPills metadata={entry.metadata} />
                  <div className="activity-actor">
                    By <strong>{entry.actor_name || 'System'}</strong>
                    {entry.actor_role && (
                      <span className="badge badge-role">{entry.actor_role}</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="pagination-bar">
            <span className="pagination-info">
              Showing {activities.length} of {pagination.total} events
            </span>
            {pagination.hasNext && (
              <button
                type="button"
                className="btn-secondary"
                disabled={loadingMore}
                onClick={handleLoadMore}
              >
                {loadingMore ? 'Loading...' : 'Load More'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
