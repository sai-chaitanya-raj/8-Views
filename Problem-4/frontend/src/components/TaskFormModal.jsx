import { useState, useEffect } from 'react';
import { createTask, updateTask, updateTaskStatus } from '../api/tasksApi';
import { fetchClients } from '../api/clientsApi';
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

const PRIORITY_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export default function TaskFormModal({
  user,
  initialTask = null,
  initialDate = '',
  clients = [],
  clientsTruncated = false,
  assignees = [],
  teams = [],
  onSaved,
  onClose,
}) {
  const isEditing = Boolean(initialTask);
  const canEditAll = hasPermission(user, PERMISSION_KEYS.TASK_UPDATE_ALL);
  const canCreate = hasPermission(user, PERMISSION_KEYS.TASK_CREATE);
  const canEmployeeUpdateStatus =
    isEditing && !canEditAll && canUpdateTaskStatus(user, initialTask);

  const [clientOptions, setClientOptions] = useState(clients);
  const [clientSearch, setClientSearch] = useState('');

  const [title, setTitle] = useState(initialTask?.title || '');
  const [clientId, setClientId] = useState(
    initialTask?.client_id || initialTask?.client?.id || clients[0]?.id || ''
  );
  const [dueDate, setDueDate] = useState(
    initialTask ? initialTask.due_date || '' : initialDate || ''
  );
  const [priority, setPriority] = useState(initialTask?.priority || 'medium');
  const [status, setStatus] = useState(initialTask?.status || 'todo');
  const [assignedTo, setAssignedTo] = useState(initialTask?.assigned_to || '');
  const [selectedTeamIds, setSelectedTeamIds] = useState(
    () => (initialTask?.teams || []).map((t) => String(t.id))
  );

  const toggleTeamId = (tid) => {
    setSelectedTeamIds((prev) =>
      prev.includes(tid) ? prev.filter((id) => id !== tid) : [...prev, tid]
    );
  };

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!clientsTruncated || isEditing) return undefined;
    const trimmed = clientSearch.trim();
    const timer = setTimeout(() => {
      fetchClients({ search: trimmed, limit: 25 })
        .then((res) => {
          const list = res.data || [];
          setClientOptions(list);
          if (!clientId && list[0]?.id) {
            setClientId(list[0].id);
          }
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [clientSearch, clientsTruncated, isEditing, clientId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      if (!isEditing) {
        if (!canCreate) {
          throw new Error('You do not have permission to create tasks.');
        }
        if (!clientId) {
          throw new Error('Please select a client.');
        }
        await createTask(clientId, {
          title: title.trim(),
          due_date: dueDate || null,
          priority,
          status,
          ...(assignedTo ? { assigned_to: assignedTo } : {}),
          ...(selectedTeamIds.length > 0 ? { team_ids: selectedTeamIds } : {}),
        });
      } else if (canEditAll) {
        await updateTask(
          initialTask.id,
          {
            title: title.trim(),
            due_date: dueDate || null,
            priority,
            status,
            assigned_to: assignedTo || null,
            team_ids: selectedTeamIds,
          },
          initialTask.updated_at || null
        );
      } else if (canEmployeeUpdateStatus) {
        await updateTaskStatus(
          initialTask.id,
          status,
          initialTask.updated_at || null
        );
      }

      onSaved();
    } catch (err) {
      setError(err.message || 'Failed to save task.');
    } finally {
      setSubmitting(false);
    }
  };

  const canSaveAny = (!isEditing && canCreate) || canEditAll || canEmployeeUpdateStatus;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Task details">
      <div className="modal-card">
        <div className="modal-header">
          <h2>
            {isEditing ? `Task #${initialTask.id}` : 'Schedule New Task'}
          </h2>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close task modal"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {isEditing && !canEditAll ? (
          <form onSubmit={handleSubmit} className="form-stack">
            <div className="task-detail-summary">
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Title:</span>
                <strong>{initialTask.title}</strong>
              </div>
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Client:</span>
                <span>{initialTask.client?.name || '—'}</span>
              </div>
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Assignee:</span>
                <span>{initialTask.assignee?.name || 'Unassigned'}</span>
              </div>
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Teams:</span>
                <span>
                  {initialTask.teams?.length > 0
                    ? initialTask.teams.map((t) => t.name).join(', ')
                    : 'None'}
                </span>
              </div>
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Priority:</span>
                <span className={`badge badge-priority-${priority}`}>
                  {PRIORITY_LABELS[priority] || priority}
                </span>
              </div>
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Due Date:</span>
                <span>{initialTask.due_date || 'Unscheduled'}</span>
              </div>
            </div>

            {canEmployeeUpdateStatus ? (
              <label className="form-field">
                <span>Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  aria-label="Modal task status"
                >
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="done">Done</option>
                </select>
              </label>
            ) : (
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Status:</span>
                <span className={`badge badge-${status}`}>
                  {STATUS_LABELS[status] || status}
                </span>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Close
              </button>
              {canEmployeeUpdateStatus && (
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                >
                  {submitting ? 'Updating...' : 'Update Status'}
                </button>
              )}
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="form-stack">
            <label className="form-field">
              <span>Task Title *</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Complete quarterly client audit"
                required
                maxLength={200}
              />
            </label>

            {!isEditing && (
              <>
                {clientsTruncated && (
                  <label className="form-field">
                    <span>Search Client (10,000+ supported)</span>
                    <input
                      type="search"
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                      placeholder="Type client name to search..."
                    />
                  </label>
                )}
                <label className="form-field">
                  <span>Client *</span>
                  <select
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    required
                    aria-label="Modal task client"
                  >
                    <option value="">Select client...</option>
                    {clientOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {isEditing && initialTask.client?.name && (
              <div className="kanban-meta-row">
                <span className="kanban-meta-label">Client:</span>
                <span>{initialTask.client.name}</span>
              </div>
            )}

            <label className="form-field">
              <span>Due Date (leave blank for Unscheduled)</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                aria-label="Modal task due date"
              />
            </label>

            <label className="form-field">
              <span>Priority</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                aria-label="Modal task priority"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>

            <label className="form-field">
              <span>Status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                aria-label="Modal task status"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="done">Done</option>
              </select>
            </label>

            <label className="form-field">
              <span>Assign To</span>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                aria-label="Modal task assignee"
              >
                <option value="">Unassigned</option>
                {assignees.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.role})
                  </option>
                ))}
              </select>
            </label>

            {teams.length > 0 && (
              <div className="form-field">
                <span>Assigned Teams</span>
                <div className="team-checkbox-group">
                  {teams.map((t) => {
                    const tid = String(t.id);
                    const checked = selectedTeamIds.includes(tid);
                    return (
                      <label key={tid} className="team-checkbox-pill">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTeamId(tid)}
                        />
                        <span>{t.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              {canSaveAny && (
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                >
                  {submitting
                    ? 'Saving...'
                    : isEditing
                      ? 'Save Changes'
                      : 'Create Task'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
