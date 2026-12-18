import { useState, useEffect, useCallback } from 'react';
import { fetchClientOverview } from '../api/workspaceApi';

const STATUS_LABELS = {
  todo: 'Pending',
  in_progress: 'In Progress',
  done: 'Completed',
};

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const formatDateOnly = (iso) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
};

export default function ClientOverviewTab({
  client,
  onNavigateSection,
}) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchClientOverview(client.id, { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        setOverview(res.data || null);
        setError('');
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setOverview(null);
        setError(err.message || 'Failed to load client overview.');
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
  }, [client.id, reloadTick]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  if (loading) {
    return (
      <div className="workspace-tab-panel" aria-live="polite" aria-busy="true">
        <div className="overview-kpi-grid">
          <div className="overview-skeleton-card" />
          <div className="overview-skeleton-card" />
          <div className="overview-skeleton-card" />
          <div className="overview-skeleton-card" />
        </div>
        <div className="state-box">Loading client overview...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="workspace-tab-panel">
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleRetry}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const profile = overview?.client || client;
  const stats = overview?.statistics || {
    total: 0,
    completed: 0,
    pending: 0,
    inProgress: 0,
    overdue: 0,
    completionPercentage: 0,
  };
  const upcomingDeadlines = overview?.upcomingDeadlines || [];
  const recentActivity = overview?.recentActivity || [];
  const pct = Math.min(100, Math.max(0, Number(stats.completionPercentage) || 0));

  return (
    <div className="workspace-tab-panel overview-tab">
      {overview?.taskScope === 'assigned_to_me' && (
        <div className="overview-scope-note">
          Showing task statistics and deadlines for tasks assigned to you.
        </div>
      )}

      <div className="overview-kpi-grid">
        <div className="calendar-kpi-card">
          <span className="calendar-kpi-label">Total Tasks</span>
          <strong className="calendar-kpi-value">{stats.total}</strong>
        </div>
        <div className="calendar-kpi-card">
          <span className="calendar-kpi-label">Completed</span>
          <strong className="calendar-kpi-value">{stats.completed}</strong>
        </div>
        <div className="calendar-kpi-card">
          <span className="calendar-kpi-label">Pending (To Do)</span>
          <strong className="calendar-kpi-value">{stats.pending}</strong>
        </div>
        <div className="calendar-kpi-card">
          <span className="calendar-kpi-label">In Progress</span>
          <strong className="calendar-kpi-value">{stats.inProgress}</strong>
        </div>
        <div className="calendar-kpi-card calendar-kpi-overdue">
          <span className="calendar-kpi-label">Overdue</span>
          <strong className="calendar-kpi-value">{stats.overdue}</strong>
        </div>
      </div>

      <div className="inline-form-card overview-progress-card">
        <div className="overview-progress-header">
          <span className="overview-progress-title">Task Completion Progress</span>
          <strong>{pct}%</strong>
        </div>
        <div
          className="overview-progress-track"
          role="progressbar"
          aria-label="Client task completion"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="overview-progress-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="overview-sections-grid">
        <section className="inline-form-card overview-panel">
          <div className="overview-panel-header">
            <h3>Upcoming Deadlines</h3>
            <button
              type="button"
              className="btn-link"
              onClick={() => onNavigateSection?.('tasks')}
            >
              Open Tasks →
            </button>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="muted">No upcoming unfinished deadlines.</p>
          ) : (
            <div className="workload-list">
              {upcomingDeadlines.map((task) => (
                <div key={task.id} className="workload-row">
                  <div>
                    <strong>{task.title}</strong>
                    <div className="task-meta">
                      <span>Due: {task.due_date}</span>
                      <span>
                        Assignee: {task.assignee?.name || 'Unassigned'}
                      </span>
                    </div>
                  </div>
                  <div className="card-actions">
                    <span className={`badge badge-priority-${task.priority || 'medium'}`}>
                      {task.priority || 'medium'}
                    </span>
                    <span className={`badge badge-${task.status}`}>
                      {STATUS_LABELS[task.status] || task.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="inline-form-card overview-panel">
          <div className="overview-panel-header">
            <h3>Recent Activity</h3>
            <button
              type="button"
              className="btn-link"
              onClick={() => onNavigateSection?.('activity')}
            >
              View Full Timeline →
            </button>
          </div>
          {recentActivity.length === 0 ? (
            <p className="muted">No activity recorded for this client yet.</p>
          ) : (
            <ul className="overview-activity-list">
              {recentActivity.map((item) => (
                <li key={item.id} className="overview-activity-item">
                  <div className="overview-activity-top">
                    <span className={`badge activity-cat-${item.category}`}>
                      {item.category}
                    </span>
                    <span className="activity-time">
                      {formatDateTime(item.created_at)}
                    </span>
                  </div>
                  <div className="overview-activity-desc">{item.description}</div>
                  <div className="muted">By {item.actor_name || 'System'}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="inline-form-card overview-panel">
        <div className="overview-panel-header">
          <h3>Client Information</h3>
          <button
            type="button"
            className="btn-link"
            onClick={() => onNavigateSection?.('access')}
          >
            Manage Ownership &amp; Access →
          </button>
        </div>
        <dl className="overview-client-dl">
          <div>
            <dt>Client Name</dt>
            <dd>{profile.name}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <span className={`badge badge-${profile.status}`}>
                {profile.status}
              </span>
            </dd>
          </div>
          <div>
            <dt>Primary Owner</dt>
            <dd>
              {profile.owner ? (
                <>
                  {profile.owner.name}
                  {profile.owner.job_title ? ` (${profile.owner.job_title})` : ''}
                </>
              ) : (
                'Unassigned'
              )}
            </dd>
          </div>
          <div>
            <dt>Assigned Teams</dt>
            <dd>
              {profile.assigned_teams?.length > 0
                ? profile.assigned_teams.map((t) => t.name).join(', ')
                : 'None'}
            </dd>
          </div>
          {profile.my_access?.effective_access_level && (
            <div>
              <dt>Your Access Level</dt>
              <dd>
                <span
                  className={`badge badge-access-${profile.my_access.effective_access_level.toLowerCase()}`}
                >
                  {profile.my_access.effective_access_level}
                </span>
              </dd>
            </div>
          )}
          <div>
            <dt>Email</dt>
            <dd>{profile.email || 'Not provided'}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{profile.phone || 'Not provided'}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{formatDateOnly(profile.created_at)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
