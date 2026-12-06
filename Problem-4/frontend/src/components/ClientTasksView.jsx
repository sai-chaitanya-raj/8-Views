import { useState, useEffect, useCallback } from 'react';
import {
  fetchClientTasks,
  createTask,
  updateTaskStatus,
} from '../api/tasksApi';

const STATUS_LABELS = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
};

export default function ClientTasksView({ client, onBack }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchClientTasks(client.id);
      setTasks(response.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load tasks.');
    } finally {
      setLoading(false);
    }
  }, [client.id]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError('');
    try {
      await createTask(client.id, {
        title: title.trim(),
        due_date: dueDate || null,
        status: 'todo',
      });
      setTitle('');
      setDueDate('');
      await loadTasks();
    } catch (err) {
      setCreateError(err.message || 'Failed to create task.');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (taskId, nextStatus) => {
    setUpdatingId(taskId);
    setError('');
    try {
      const response = await updateTaskStatus(taskId, nextStatus);
      const updatedTask = response.data;
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? updatedTask : t))
      );
    } catch (err) {
      setError(err.message || 'Failed to update task status.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onBack}
            style={{ marginBottom: '0.75rem' }}
          >
            ← Back to Clients
          </button>
          <div className="client-title-row">
            <h1>{client.name}</h1>
            <span className={`badge badge-${client.status}`}>
              {client.status}
            </span>
          </div>
          <p className="subtitle">Manage tasks for {client.name}.</p>
        </div>
      </div>

      <form onSubmit={handleCreateTask} className="inline-form-card">
        {createError && (
          <div className="alert alert-error" role="alert">
            {createError}
          </div>
        )}
        <div className="inline-form-grid">
          <label className="form-field">
            <span>Task Title *</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Prepare monthly analytics report"
              required
              maxLength={200}
            />
          </label>
          <label className="form-field">
            <span>Due Date</span>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary" disabled={creating}>
            {creating ? 'Adding...' : '+ Add Task'}
          </button>
        </div>
      </form>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={loadTasks}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading tasks...
        </div>
      ) : tasks.length === 0 ? (
        <div className="state-box">
          <p>No tasks for this client yet. Add the first task above.</p>
        </div>
      ) : (
        <div className="card-list">
          {tasks.map((task) => (
            <div key={task.id} className="task-card">
              <div className="task-info">
                <div className="client-title-row">
                  <h3>{task.title}</h3>
                  <span className={`badge badge-${task.status}`}>
                    {STATUS_LABELS[task.status] || task.status}
                  </span>
                </div>
                <div className="task-meta">
                  <span>
                    Due: {task.due_date ? task.due_date : 'No due date'}
                  </span>
                </div>
              </div>

              <div className="card-actions">
                <select
                  className="status-select"
                  value={task.status}
                  disabled={updatingId === task.id}
                  onChange={(e) => handleStatusChange(task.id, e.target.value)}
                  aria-label={`Status for ${task.title}`}
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="done">Done</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
