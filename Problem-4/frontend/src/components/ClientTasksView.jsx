import { useState, useEffect, useCallback } from 'react';
import {
  fetchClientTasks,
  createTask,
  updateTask,
  updateTaskStatus,
  addTaskDependency,
  removeTaskDependency,
} from '../api/tasksApi';
import { fetchAgencyUsers } from '../api/authApi';
import {
  PERMISSION_KEYS,
  hasPermission,
  canUpdateTaskStatus,
} from '../utils/permissions';

const STATUS_LABELS = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
};

export default function ClientTasksView({
  client,
  onBack,
  user,
  embedded = false,
  onDirtyChange,
}) {
  const canCreateTask = hasPermission(user, PERMISSION_KEYS.TASK_CREATE);
  const canAssignTasks = hasPermission(user, PERMISSION_KEYS.TASK_ASSIGN);
  const canManageDependencies = hasPermission(
    user,
    PERMISSION_KEYS.TASK_DEPENDENCY_MANAGE
  );
  const canManageTasks = canCreateTask || canAssignTasks || canManageDependencies;

  const [tasks, setTasks] = useState([]);
  const [agencyUsers, setAgencyUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState('medium');
  const [assignedTo, setAssignedTo] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);
  const [depSelections, setDepSelections] = useState({});
  const [depBusyTaskId, setDepBusyTaskId] = useState(null);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchClientTasks(client.id);
      setTasks(response.data || []);
    } catch (err) {
      setTasks([]);
      setError(err.message || 'Failed to load tasks.');
    } finally {
      setLoading(false);
    }
  }, [client.id]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    const dirty = Boolean(title.trim() || dueDate || assignedTo);
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [title, dueDate, assignedTo, onDirtyChange]);

  useEffect(() => {
    if (!canAssignTasks) return;
    fetchAgencyUsers()
      .then((res) => setAgencyUsers(res.data || []))
      .catch(() => setAgencyUsers([]));
  }, [canAssignTasks]);

  const handleCreateTask = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError('');
    try {
      await createTask(client.id, {
        title: title.trim(),
        due_date: dueDate || null,
        priority,
        ...(assignedTo ? { assigned_to: assignedTo } : {}),
        status: 'todo',
      });
      setTitle('');
      setDueDate('');
      setPriority('medium');
      setAssignedTo('');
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
        prev.map((t) => {
          if (t.id === taskId) {
            return updatedTask;
          }
          if (Array.isArray(t.dependencies) && t.dependencies.length > 0) {
            return {
              ...t,
              dependencies: t.dependencies.map((d) =>
                d.id === taskId ? { ...d, status: updatedTask.status } : d
              ),
            };
          }
          return t;
        })
      );
    } catch (err) {
      setError(err.message || 'Failed to update task status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleAddDependency = async (taskId) => {
    const dependsOnTaskId = depSelections[taskId];
    if (!dependsOnTaskId) return;
    setDepBusyTaskId(taskId);
    setError('');
    try {
      await addTaskDependency(taskId, dependsOnTaskId);
      setDepSelections((prev) => ({ ...prev, [taskId]: '' }));
      await loadTasks();
    } catch (err) {
      setError(err.message || 'Failed to add dependency.');
    } finally {
      setDepBusyTaskId(null);
    }
  };

  const handleRemoveDependency = async (taskId, dependsOnTaskId) => {
    setDepBusyTaskId(taskId);
    setError('');
    try {
      await removeTaskDependency(taskId, dependsOnTaskId);
      await loadTasks();
    } catch (err) {
      setError(err.message || 'Failed to remove dependency.');
    } finally {
      setDepBusyTaskId(null);
    }
  };

  const handleAssigneeChange = async (taskId, nextAssignee) => {
    setUpdatingId(taskId);
    setError('');
    try {
      const response = await updateTask(taskId, {
        assigned_to: nextAssignee || null,
      });
      const updatedTask = response.data;
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updatedTask : t)));
    } catch (err) {
      setError(err.message || 'Failed to reassign task.');
    } finally {
      setUpdatingId(null);
    }
  };

  const activeUsers = agencyUsers.filter(
    (m) => m.membership_status !== 'SUSPENDED'
  );
  const userNameById = new Map(agencyUsers.map((u) => [u.id, u.name]));

  return (
    <section className={embedded ? 'workspace-tab-panel' : 'page-section'}>
      {!embedded && (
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
            <p className="subtitle">
              Manage tasks and prerequisites for {client.name}.
            </p>
          </div>
        </div>
      )}

      {canManageTasks && (
        <form onSubmit={handleCreateTask} className="inline-form-card">
          {createError && (
            <div className="alert alert-error" role="alert">
              {createError}
            </div>
          )}
          <div className="inline-form-grid-assign">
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
            <label className="form-field">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                aria-label="Task priority"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="form-field">
              <span>Assign To</span>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                aria-label="Assign task to"
              >
                <option value="">Unassigned</option>
                {activeUsers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.role})
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn-primary" disabled={creating}>
              {creating ? 'Adding...' : '+ Add Task'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={loadTasks}>
            Refresh
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading tasks...
        </div>
      ) : tasks.length === 0 ? (
        <div className="state-box">
          <p>
            No tasks for this client yet.
            {canManageTasks ? ' Add the first task above.' : ''}
          </p>
        </div>
      ) : (
        <div className="card-list">
          {tasks.map((task) => {
            const currentDepIds = new Set(
              (task.dependencies || []).map((d) => d.id)
            );
            const availablePrereqs = tasks.filter(
              (other) => other.id !== task.id && !currentDepIds.has(other.id)
            );
            const canChangeStatus = canUpdateTaskStatus(user, task);

            return (
              <div key={task.id} className="task-card task-card-vertical">
                <div className="task-top-row">
                  <div className="task-info">
                    <div className="client-title-row">
                      <h3>{task.title}</h3>
                      <span className={`badge badge-priority-${task.priority || 'medium'}`}>
                        {task.priority || 'medium'}
                      </span>
                      <span className={`badge badge-${task.status}`}>
                        {STATUS_LABELS[task.status] || task.status}
                      </span>
                    </div>
                    <div className="task-meta">
                      <span>
                        Due: {task.due_date ? task.due_date : 'No due date'}
                      </span>
                      {task.assigned_to && !canAssignTasks && (
                        <span>
                          Assigned:{' '}
                          {userNameById.get(task.assigned_to) ||
                            `User #${task.assigned_to}`}
                        </span>
                      )}
                    </div>
                  </div>

                  {(canChangeStatus || canAssignTasks) && (
                    <div className="card-actions">
                      {canAssignTasks && (
                        <select
                          className="status-select"
                          value={task.assigned_to || ''}
                          disabled={updatingId === task.id}
                          onChange={(e) =>
                            handleAssigneeChange(task.id, e.target.value)
                          }
                          aria-label={`Assignee for ${task.title}`}
                        >
                          <option value="">Unassigned</option>
                          {activeUsers.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.name} ({member.role})
                            </option>
                          ))}
                        </select>
                      )}
                      {canChangeStatus && (
                        <select
                          className="status-select"
                          value={task.status}
                          disabled={updatingId === task.id}
                          onChange={(e) =>
                            handleStatusChange(task.id, e.target.value)
                          }
                          aria-label={`Status for ${task.title}`}
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="done">Done</option>
                        </select>
                      )}
                    </div>
                  )}
                </div>

                <div className="task-deps-row">
                  <span className="deps-label">Depends on:</span>
                  {task.dependencies && task.dependencies.length > 0 ? (
                    <div className="deps-chips">
                      {task.dependencies.map((dep) => (
                        <span
                          key={dep.id}
                          className={`dep-chip dep-chip-${dep.status}`}
                        >
                          {dep.title} ({STATUS_LABELS[dep.status] || dep.status})
                          {canManageDependencies && (
                            <button
                              type="button"
                              className="dep-remove-btn"
                              title="Remove dependency"
                              disabled={depBusyTaskId === task.id}
                              onClick={() =>
                                handleRemoveDependency(task.id, dep.id)
                              }
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">None</span>
                  )}

                  {canManageDependencies && availablePrereqs.length > 0 && (
                    <div className="dep-add-controls">
                      <select
                        className="dep-select"
                        value={depSelections[task.id] || ''}
                        onChange={(e) =>
                          setDepSelections((prev) => ({
                            ...prev,
                            [task.id]: e.target.value,
                          }))
                        }
                        aria-label={`Add prerequisite for ${task.title}`}
                      >
                        <option value="">+ Add prerequisite...</option>
                        {availablePrereqs.map((other) => (
                          <option key={other.id} value={other.id}>
                            {other.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        disabled={
                          !depSelections[task.id] || depBusyTaskId === task.id
                        }
                        onClick={() => handleAddDependency(task.id)}
                      >
                        Link
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
