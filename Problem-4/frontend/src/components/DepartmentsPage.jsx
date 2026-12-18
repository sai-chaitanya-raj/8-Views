import { useState, useEffect, useCallback } from 'react';
import {
  fetchDepartments,
  fetchDepartmentById,
  createDepartment,
  updateDepartment,
  activateDepartment,
  deactivateDepartment,
} from '../api/orgApi';
import { PERMISSION_KEYS, hasPermission } from '../utils/permissions';

const PAGE_SIZE = 10;

export default function DepartmentsPage({ user, onOpenDepartmentTeams }) {
  const canCreate = hasPermission(user, PERMISSION_KEYS.DEPARTMENT_CREATE);
  const canUpdate = hasPermission(user, PERMISSION_KEYS.DEPARTMENT_UPDATE);
  const canManage = hasPermission(user, PERMISSION_KEYS.DEPARTMENT_MANAGE);

  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    page: 1,
    limit: PAGE_SIZE,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeactivateId, setConfirmDeactivateId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [selectedDept, setSelectedDept] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchDepartments({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        page,
        limit: PAGE_SIZE,
      });
      setDepartments(res.data || []);
      if (res.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      setDepartments([]);
      setError(err.message || 'Failed to load departments.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, page]);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  const loadDepartmentDetail = async (departmentId) => {
    setDetailLoading(true);
    setDetailError('');
    try {
      const res = await fetchDepartmentById(departmentId);
      setSelectedDept(res.data || null);
    } catch (err) {
      setDetailError(err.message || 'Failed to load department details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setCreateError('Department name is required.');
      return;
    }

    setCreating(true);
    setCreateError('');
    setFeedback('');
    try {
      await createDepartment({
        name: trimmedName,
        description: newDescription.trim() || null,
      });
      setNewName('');
      setNewDescription('');
      setShowCreateForm(false);
      setFeedback(`Department "${trimmedName}" created.`);
      setPage(1);
      await loadDepartments();
    } catch (err) {
      setCreateError(err.message || 'Failed to create department.');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (dept) => {
    setEditingId(dept.id);
    setEditName(dept.name);
    setEditDescription(dept.description || '');
    setEditError('');
    setConfirmDeactivateId(null);
  };

  const handleSaveEdit = async (e, departmentId) => {
    e.preventDefault();
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('Department name is required.');
      return;
    }

    setSavingEdit(true);
    setEditError('');
    setFeedback('');
    try {
      await updateDepartment(departmentId, {
        name: trimmedName,
        description: editDescription.trim() || null,
      });
      setEditingId(null);
      setFeedback(`Department "${trimmedName}" updated.`);
      await loadDepartments();
      if (selectedDept?.id === departmentId) {
        await loadDepartmentDetail(departmentId);
      }
    } catch (err) {
      setEditError(err.message || 'Failed to update department.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (dept, activate) => {
    setBusyId(dept.id);
    setError('');
    setFeedback('');
    try {
      if (activate) {
        await activateDepartment(dept.id);
        setFeedback(`Department "${dept.name}" activated.`);
      } else {
        await deactivateDepartment(dept.id);
        setFeedback(`Department "${dept.name}" deactivated.`);
        setConfirmDeactivateId(null);
      }
      await loadDepartments();
      if (selectedDept?.id === dept.id) {
        await loadDepartmentDetail(dept.id);
      }
    } catch (err) {
      setError(err.message || 'Failed to update department status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Departments</h1>
          <p className="subtitle">
            Organize your agency structure into departments and review team
            coverage.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setShowCreateForm((prev) => !prev);
              setCreateError('');
            }}
          >
            {showCreateForm ? 'Close Form' : '+ Add Department'}
          </button>
        )}
      </div>

      {feedback && (
        <div className="alert alert-success" role="status">
          <span>{feedback}</span>
        </div>
      )}

      {showCreateForm && canCreate && (
        <form onSubmit={handleCreate} className="inline-form-card">
          <h3>Create Department</h3>
          {createError && (
            <div className="alert alert-error" role="alert">
              {createError}
            </div>
          )}
          <div className="team-form-grid">
            <label className="form-field">
              <span>Department Name *</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Development"
                maxLength={150}
              />
            </label>
            <label className="form-field">
              <span>Description</span>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Optional description"
                maxLength={500}
              />
            </label>
            <button type="submit" className="btn-primary" disabled={creating}>
              {creating ? 'Creating...' : 'Create Department'}
            </button>
          </div>
        </form>
      )}

      <div className="toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search departments by name..."
          aria-label="Search departments by name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className="status-select"
          aria-label="Filter by department status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </select>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={loadDepartments}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading departments...
        </div>
      ) : departments.length === 0 ? (
        <div className="state-box">
          <p>
            {search || statusFilter
              ? 'No departments match your current filters.'
              : 'No departments found yet.'}
          </p>
        </div>
      ) : (
        <>
          <div className="card-list">
            {departments.map((dept) => {
              const isEditing = editingId === dept.id;
              const isActive = dept.status === 'ACTIVE';

              return (
                <div key={dept.id} className="task-card org-card">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveEdit(e, dept.id)}
                      className="org-edit-form"
                    >
                      {editError && (
                        <div className="alert alert-error" role="alert">
                          {editError}
                        </div>
                      )}
                      <div className="team-form-grid">
                        <label className="form-field">
                          <span>Name *</span>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            aria-label={`Edit name for ${dept.name}`}
                          />
                        </label>
                        <label className="form-field">
                          <span>Description</span>
                          <input
                            type="text"
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            aria-label={`Edit description for ${dept.name}`}
                          />
                        </label>
                      </div>
                      <div className="card-actions">
                        <button
                          type="submit"
                          className="btn-primary btn-sm"
                          disabled={savingEdit}
                        >
                          {savingEdit ? 'Saving...' : 'Save Changes'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="task-info">
                        <div className="client-title-row">
                          <h3>{dept.name}</h3>
                          <span
                            className={`badge ${
                              isActive ? 'badge-active' : 'badge-paused'
                            }`}
                          >
                            {dept.status}
                          </span>
                          <span className="badge badge-todo">
                            {dept.team_count} {dept.team_count === 1 ? 'team' : 'teams'}
                          </span>
                        </div>
                        {dept.description && (
                          <p className="org-description">{dept.description}</p>
                        )}
                      </div>

                      <div className="card-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => loadDepartmentDetail(dept.id)}
                        >
                          Details
                        </button>
                        {onOpenDepartmentTeams && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => onOpenDepartmentTeams(dept.id)}
                          >
                            View Teams
                          </button>
                        )}
                        {canUpdate && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => startEdit(dept)}
                          >
                            Edit
                          </button>
                        )}
                        {canManage &&
                          (isActive ? (
                            confirmDeactivateId === dept.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn-danger-outline btn-sm"
                                  disabled={busyId === dept.id}
                                  onClick={() => handleStatusChange(dept, false)}
                                >
                                  Confirm Deactivate
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  onClick={() => setConfirmDeactivateId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn-danger-outline btn-sm"
                                disabled={busyId === dept.id}
                                onClick={() => setConfirmDeactivateId(dept.id)}
                              >
                                Deactivate
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              disabled={busyId === dept.id}
                              onClick={() => handleStatusChange(dept, true)}
                            >
                              Activate
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pagination-bar">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total}{' '}
              total)
            </span>
            <div className="pagination-actions">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={!pagination.hasPrev}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={!pagination.hasNext}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {(detailLoading || detailError || selectedDept) && (
        <div className="inline-form-card org-detail-panel">
          <div className="overview-panel-header">
            <h3>
              {selectedDept
                ? `Department Details: ${selectedDept.name}`
                : 'Department Details'}
            </h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setSelectedDept(null);
                setDetailError('');
              }}
            >
              Close
            </button>
          </div>
          {detailLoading ? (
            <div className="state-box">Loading department details...</div>
          ) : detailError ? (
            <div className="alert alert-error" role="alert">
              {detailError}
            </div>
          ) : (
            selectedDept && (
              <div>
                <p className="subtitle">
                  {selectedDept.description || 'No description provided.'}
                </p>
                <h4 className="org-subheading">
                  Teams in {selectedDept.name} ({selectedDept.teams?.length || 0})
                </h4>
                {!selectedDept.teams || selectedDept.teams.length === 0 ? (
                  <p className="subtitle">No teams in this department yet.</p>
                ) : (
                  <ul className="overview-activity-list">
                    {selectedDept.teams.map((t) => (
                      <li key={t.id} className="overview-activity-item">
                        <div className="overview-activity-top">
                          <strong>{t.name}</strong>
                          <span
                            className={`badge ${
                              t.status === 'ACTIVE'
                                ? 'badge-active'
                                : 'badge-paused'
                            }`}
                          >
                            {t.status}
                          </span>
                        </div>
                        <span className="subtitle">
                          {t.member_count} members • {t.manager_count} managers
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}
