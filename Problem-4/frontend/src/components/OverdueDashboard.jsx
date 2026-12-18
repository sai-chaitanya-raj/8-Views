import { useState, useEffect, useCallback } from 'react';
import { fetchOverdueTasks } from '../api/tasksApi';

export default function OverdueDashboard({ onSelectClient }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOverdue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchOverdueTasks();
      setTasks(response.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load overdue tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverdue();
  }, [loadOverdue]);

  // Group overdue tasks by client for a clear per-client summary
  const groupedByClient = tasks.reduce((acc, task) => {
    const clientId = task.client.id;
    if (!acc[clientId]) {
      acc[clientId] = {
        client: task.client,
        tasks: [],
      };
    }
    acc[clientId].tasks.push(task);
    return acc;
  }, {});

  const clientGroups = Object.values(groupedByClient);

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Overdue Tasks</h1>
          <p className="subtitle">
            Incomplete tasks past their due date, grouped by client.
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={loadOverdue}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={loadOverdue}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading overdue tasks...
        </div>
      ) : clientGroups.length === 0 ? (
        <div className="state-box">
          <p>No overdue tasks! Everything is on track.</p>
        </div>
      ) : (
        <div className="card-list">
          {clientGroups.map(({ client, tasks: clientTasks }) => (
            <div key={client.id} className="overdue-group-card">
              <div className="overdue-group-header">
                <div className="client-title-row">
                  <h3>{client.name}</h3>
                  <span className="badge badge-overdue">
                    {clientTasks.length} overdue
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => onSelectClient(client)}
                >
                  Open Client Tasks →
                </button>
              </div>
              <ul className="overdue-task-list">
                {clientTasks.map((task) => (
                  <li key={task.id} className="overdue-task-item">
                    <span>
                      <strong>{task.title}</strong> ({task.status.replace('_', ' ')})
                      {task.assignee?.name ? ` · ${task.assignee.name}` : ' · Unassigned'}
                      {task.teams?.length > 0
                        ? ` · Teams: ${task.teams.map((t) => t.name).join(', ')}`
                        : ''}
                    </span>
                    <span className="overdue-days">
                      Due {task.due_date} · {task.days_overdue}d overdue
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
