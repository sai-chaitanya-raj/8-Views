import { useState, useEffect, useCallback } from 'react';
import {
  fetchDepartments,
  fetchTeams,
  fetchTeamById,
  createTeam,
  updateTeam,
  activateTeam,
  deactivateTeam,
  fetchTeamMembers,
  addTeamMember,
  updateTeamMemberStatus,
  removeTeamMember,
  assignTeamManager,
  removeTeamManager,
} from '../api/orgApi';
import { fetchAgencyUsers } from '../api/authApi';
import { PERMISSION_KEYS, ROLES, hasPermission } from '../utils/permissions';

const PAGE_SIZE = 10;

export default function TeamsPage({ user, initialDepartmentId = '' }) {
  const canCreate = hasPermission(user, PERMISSION_KEYS.ORG_TEAM_CREATE);
  const canUpdate = hasPermission(user, PERMISSION_KEYS.ORG_TEAM_UPDATE);
  const canManageStatus = hasPermission(user, PERMISSION_KEYS.ORG_TEAM_MANAGE);
  const canManageMembers = hasPermission(user, PERMISSION_KEYS.TEAM_MEMBER_MANAGE);
  const canManageManagers = hasPermission(
    user,
    PERMISSION_KEYS.TEAM_MANAGER_MANAGE
  );
  const canLoadAgencyUsers = canManageMembers || canManageManagers;

  const [departments, setDepartments] = useState([]);
  const [agencyUsers, setAgencyUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState(
    initialDepartmentId || ''
  );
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
  const [newDepartmentId, setNewDepartmentId] = useState(
    initialDepartmentId || ''
  );
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editDepartmentId, setEditDepartmentId] = useState('');
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeactivateId, setConfirmDeactivateId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [selectedTeam, setSelectedTeam] = useState(null);
  const [members, setMembers] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailActionError, setDetailActionError] = useState('');

  const [selectedUserId, setSelectedUserId] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [selectedManagerId, setSelectedManagerId] = useState('');
  const [assigningManager, setAssigningManager] = useState(false);
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState(null);
  const [confirmRemoveManagerId, setConfirmRemoveManagerId] = useState(null);

  useEffect(() => {
    setDepartmentFilter(initialDepartmentId || '');
    if (initialDepartmentId) {
      setNewDepartmentId(initialDepartmentId);
    }
    setPage(1);
  }, [initialDepartmentId]);

  const loadTeams = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [teamsRes, deptsRes] = await Promise.all([
        fetchTeams({
          search: search.trim() || undefined,
          department_id: departmentFilter || undefined,
          status: statusFilter || undefined,
          page,
          limit: PAGE_SIZE,
        }),
        fetchDepartments({ limit: 100 }),
      ]);
      setTeams(teamsRes.data || []);
      if (teamsRes.pagination) {
        setPagination(teamsRes.pagination);
      }
      setDepartments(deptsRes.data || []);
    } catch (err) {
      setTeams([]);
      setError(err.message || 'Failed to load teams.');
    } finally {
      setLoading(false);
    }
  }, [search, departmentFilter, statusFilter, page]);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  useEffect(() => {
    if (!canLoadAgencyUsers) return;
    let active = true;
    fetchAgencyUsers()
      .then((res) => {
        if (active) {
          setAgencyUsers(res.data || []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [canLoadAgencyUsers]);

  const loadTeamDetail = async (teamId) => {
    setDetailLoading(true);
    setDetailError('');
    setDetailActionError('');
    setConfirmRemoveMemberId(null);
    setConfirmRemoveManagerId(null);
    try {
      const [teamRes, membersRes] = await Promise.all([
        fetchTeamById(teamId),
        fetchTeamMembers(teamId, { limit: 100 }),
      ]);
      setSelectedTeam(teamRes.data || null);
      setMembers(membersRes.data || []);
    } catch (err) {
      setDetailError(err.message || 'Failed to load team details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newDepartmentId) {
      setCreateError('Please select a department.');
      return;
    }
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setCreateError('Team name is required.');
      return;
    }

    setCreating(true);
    setCreateError('');
    setFeedback('');
    try {
      await createTeam({
        department_id: newDepartmentId,
        name: trimmedName,
        description: newDescription.trim() || null,
      });
      setNewName('');
      setNewDescription('');
      setShowCreateForm(false);
      setFeedback(`Team "${trimmedName}" created.`);
      setPage(1);
      await loadTeams();
    } catch (err) {
      setCreateError(err.message || 'Failed to create team.');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (team) => {
    setEditingId(team.id);
    setEditDepartmentId(team.department_id);
    setEditName(team.name);
    setEditDescription(team.description || '');
    setEditError('');
    setConfirmDeactivateId(null);
  };

  const handleSaveEdit = async (e, teamId) => {
    e.preventDefault();
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError('Team name is required.');
      return;
    }

    setSavingEdit(true);
    setEditError('');
    setFeedback('');
    try {
      await updateTeam(teamId, {
        department_id: editDepartmentId,
        name: trimmedName,
        description: editDescription.trim() || null,
      });
      setEditingId(null);
      setFeedback(`Team "${trimmedName}" updated.`);
      await loadTeams();
      if (selectedTeam?.id === teamId) {
        await loadTeamDetail(teamId);
      }
    } catch (err) {
      setEditError(err.message || 'Failed to update team.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (team, activate) => {
    setBusyId(team.id);
    setError('');
    setFeedback('');
    try {
      if (activate) {
        await activateTeam(team.id);
        setFeedback(`Team "${team.name}" activated.`);
      } else {
        await deactivateTeam(team.id);
        setFeedback(`Team "${team.name}" deactivated.`);
        setConfirmDeactivateId(null);
      }
      await loadTeams();
      if (selectedTeam?.id === team.id) {
        await loadTeamDetail(team.id);
      }
    } catch (err) {
      setError(err.message || 'Failed to update team status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!selectedTeam || !selectedUserId) return;
    setAddingMember(true);
    setDetailActionError('');
    try {
      await addTeamMember(selectedTeam.id, { user_id: selectedUserId });
      setSelectedUserId('');
      setFeedback('Team member added.');
      await Promise.all([loadTeamDetail(selectedTeam.id), loadTeams()]);
    } catch (err) {
      setDetailActionError(err.message || 'Failed to add team member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleMemberStatusToggle = async (member) => {
    if (!selectedTeam) return;
    const nextStatus = member.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setDetailActionError('');
    try {
      await updateTeamMemberStatus(selectedTeam.id, member.user_id, nextStatus);
      setFeedback(`Updated membership status to ${nextStatus}.`);
      await loadTeamDetail(selectedTeam.id);
    } catch (err) {
      setDetailActionError(err.message || 'Failed to update member status.');
    }
  };

  const handleRemoveMember = async (userId) => {
    if (!selectedTeam) return;
    setDetailActionError('');
    try {
      await removeTeamMember(selectedTeam.id, userId);
      setConfirmRemoveMemberId(null);
      setFeedback('Team member removed.');
      await Promise.all([loadTeamDetail(selectedTeam.id), loadTeams()]);
    } catch (err) {
      setDetailActionError(err.message || 'Failed to remove team member.');
    }
  };

  const handleAssignManager = async (e) => {
    e.preventDefault();
    if (!selectedTeam || !selectedManagerId) return;
    setAssigningManager(true);
    setDetailActionError('');
    try {
      await assignTeamManager(selectedTeam.id, selectedManagerId);
      setSelectedManagerId('');
      setFeedback('Team manager assigned.');
      await Promise.all([loadTeamDetail(selectedTeam.id), loadTeams()]);
    } catch (err) {
      setDetailActionError(err.message || 'Failed to assign team manager.');
    } finally {
      setAssigningManager(false);
    }
  };

  const handleRemoveManager = async (userId) => {
    if (!selectedTeam) return;
    setDetailActionError('');
    try {
      await removeTeamManager(selectedTeam.id, userId);
      setConfirmRemoveManagerId(null);
      setFeedback('Team manager removed.');
      await Promise.all([loadTeamDetail(selectedTeam.id), loadTeams()]);
    } catch (err) {
      setDetailActionError(err.message || 'Failed to remove team manager.');
    }
  };

  const activeDepartments = departments.filter((d) => d.status === 'ACTIVE');
  const activeAgencyUsers = agencyUsers.filter(
    (u) => u.membership_status !== 'SUSPENDED'
  );
  const eligibleManagers = activeAgencyUsers.filter(
    (u) => u.role === ROLES.ADMIN || u.role === ROLES.MANAGER
  );

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Teams</h1>
          <p className="subtitle">
            Manage department teams, team members, and designated team managers.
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
            {showCreateForm ? 'Close Form' : '+ Add Team'}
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
          <h3>Create Team</h3>
          {createError && (
            <div className="alert alert-error" role="alert">
              {createError}
            </div>
          )}
          <div className="team-form-grid">
            <label className="form-field">
              <span>Department *</span>
              <select
                value={newDepartmentId}
                onChange={(e) => setNewDepartmentId(e.target.value)}
                aria-label="Team department"
              >
                <option value="">Select department</option>
                {activeDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Team Name *</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Backend Team"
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
              {creating ? 'Creating...' : 'Create Team'}
            </button>
          </div>
        </form>
      )}

      <div className="toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search teams by name..."
          aria-label="Search teams by name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className="status-select"
          aria-label="Filter by department"
          value={departmentFilter}
          onChange={(e) => {
            setDepartmentFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          className="status-select"
          aria-label="Filter by team status"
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
            onClick={loadTeams}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box" aria-live="polite">
          Loading teams...
        </div>
      ) : teams.length === 0 ? (
        <div className="state-box">
          <p>
            {search || departmentFilter || statusFilter
              ? 'No teams match your current filters.'
              : 'No teams found yet.'}
          </p>
        </div>
      ) : (
        <>
          <div className="card-list">
            {teams.map((team) => {
              const isEditing = editingId === team.id;
              const isActive = team.status === 'ACTIVE';

              return (
                <div key={team.id} className="task-card org-card">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveEdit(e, team.id)}
                      className="org-edit-form"
                    >
                      {editError && (
                        <div className="alert alert-error" role="alert">
                          {editError}
                        </div>
                      )}
                      <div className="team-form-grid">
                        <label className="form-field">
                          <span>Department *</span>
                          <select
                            value={editDepartmentId}
                            onChange={(e) => setEditDepartmentId(e.target.value)}
                            aria-label={`Edit department for ${team.name}`}
                          >
                            {activeDepartments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="form-field">
                          <span>Name *</span>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            aria-label={`Edit name for ${team.name}`}
                          />
                        </label>
                        <label className="form-field">
                          <span>Description</span>
                          <input
                            type="text"
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            aria-label={`Edit description for ${team.name}`}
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
                          <h3>{team.name}</h3>
                          {team.department && (
                            <span className="badge badge-role">
                              {team.department.name}
                            </span>
                          )}
                          <span
                            className={`badge ${
                              isActive ? 'badge-active' : 'badge-paused'
                            }`}
                          >
                            {team.status}
                          </span>
                          <span className="badge badge-todo">
                            {team.member_count}{' '}
                            {team.member_count === 1 ? 'member' : 'members'}
                          </span>
                        </div>
                        {team.description && (
                          <p className="org-description">{team.description}</p>
                        )}
                        <div className="task-meta">
                          <span>
                            Managers:{' '}
                            {team.managers && team.managers.length > 0
                              ? team.managers
                                  .map((m) => m.user?.name || `User #${m.user_id}`)
                                  .join(', ')
                              : 'None assigned'}
                          </span>
                        </div>
                      </div>

                      <div className="card-actions">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => loadTeamDetail(team.id)}
                        >
                          Manage & Members
                        </button>
                        {canUpdate && (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => startEdit(team)}
                          >
                            Edit
                          </button>
                        )}
                        {canManageStatus &&
                          (isActive ? (
                            confirmDeactivateId === team.id ? (
                              <>
                                <button
                                  type="button"
                                  className="btn-danger-outline btn-sm"
                                  disabled={busyId === team.id}
                                  onClick={() => handleStatusChange(team, false)}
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
                                disabled={busyId === team.id}
                                onClick={() => setConfirmDeactivateId(team.id)}
                              >
                                Deactivate
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              disabled={busyId === team.id}
                              onClick={() => handleStatusChange(team, true)}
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

      {(detailLoading || detailError || selectedTeam) && (
        <div className="inline-form-card org-detail-panel">
          <div className="overview-panel-header">
            <h3>
              {selectedTeam
                ? `Team Workspace: ${selectedTeam.name}`
                : 'Team Details'}
            </h3>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => {
                setSelectedTeam(null);
                setMembers([]);
                setDetailError('');
                setDetailActionError('');
              }}
            >
              Close
            </button>
          </div>

          {detailLoading ? (
            <div className="state-box">Loading team members and managers...</div>
          ) : detailError ? (
            <div className="alert alert-error" role="alert">
              {detailError}
            </div>
          ) : (
            selectedTeam && (
              <div className="org-detail-columns">
                {detailActionError && (
                  <div className="alert alert-error" role="alert">
                    {detailActionError}
                  </div>
                )}

                <div className="org-subsection">
                  <h4>Team Managers ({selectedTeam.managers?.length || 0})</h4>
                  {canManageManagers && selectedTeam.status === 'ACTIVE' && (
                    <form onSubmit={handleAssignManager} className="toolbar">
                      <select
                        className="status-select"
                        value={selectedManagerId}
                        onChange={(e) => setSelectedManagerId(e.target.value)}
                        aria-label="Select team manager"
                      >
                        <option value="">Assign a manager...</option>
                        {eligibleManagers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="btn-primary btn-sm"
                        disabled={!selectedManagerId || assigningManager}
                      >
                        {assigningManager ? 'Assigning...' : 'Assign Manager'}
                      </button>
                    </form>
                  )}

                  {!selectedTeam.managers || selectedTeam.managers.length === 0 ? (
                    <p className="subtitle">No managers assigned yet.</p>
                  ) : (
                    <div className="card-list">
                      {selectedTeam.managers.map((mgr) => (
                        <div key={mgr.id} className="task-card">
                          <div className="task-info">
                            <div className="client-title-row">
                              <strong>
                                {mgr.user?.name || `User #${mgr.user_id}`}
                              </strong>
                              {mgr.user?.role && (
                                <span className="badge badge-role">
                                  {mgr.user.role}
                                </span>
                              )}
                            </div>
                            <span className="subtitle">{mgr.user?.email}</span>
                          </div>
                          {canManageManagers && (
                            <div className="card-actions">
                              {confirmRemoveManagerId === mgr.user_id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-danger-outline btn-sm"
                                    onClick={() => handleRemoveManager(mgr.user_id)}
                                  >
                                    Confirm Remove
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={() => setConfirmRemoveManagerId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-danger-outline btn-sm"
                                  onClick={() =>
                                    setConfirmRemoveManagerId(mgr.user_id)
                                  }
                                >
                                  Remove Manager
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="org-subsection">
                  <h4>Team Members ({members.length})</h4>
                  {canManageMembers && selectedTeam.status === 'ACTIVE' && (
                    <form onSubmit={handleAddMember} className="toolbar">
                      <select
                        className="status-select"
                        value={selectedUserId}
                        onChange={(e) => setSelectedUserId(e.target.value)}
                        aria-label="Select employee to add"
                      >
                        <option value="">Add agency member...</option>
                        {activeAgencyUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role})
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="btn-primary btn-sm"
                        disabled={!selectedUserId || addingMember}
                      >
                        {addingMember ? 'Adding...' : '+ Add Member'}
                      </button>
                    </form>
                  )}

                  {members.length === 0 ? (
                    <p className="subtitle">No members in this team yet.</p>
                  ) : (
                    <div className="card-list">
                      {members.map((member) => (
                        <div key={member.id} className="task-card">
                          <div className="task-info">
                            <div className="client-title-row">
                              <strong>
                                {member.user?.name || `User #${member.user_id}`}
                              </strong>
                              {member.user?.role && (
                                <span className="badge badge-role">
                                  {member.user.role}
                                </span>
                              )}
                              <span
                                className={`badge ${
                                  member.status === 'ACTIVE'
                                    ? 'badge-active'
                                    : 'badge-paused'
                                }`}
                              >
                                {member.status}
                              </span>
                            </div>
                            <span className="subtitle">{member.user?.email}</span>
                          </div>

                          {canManageMembers && (
                            <div className="card-actions">
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => handleMemberStatusToggle(member)}
                              >
                                {member.status === 'ACTIVE'
                                  ? 'Set Inactive'
                                  : 'Set Active'}
                              </button>
                              {confirmRemoveMemberId === member.user_id ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn-danger-outline btn-sm"
                                    onClick={() =>
                                      handleRemoveMember(member.user_id)
                                    }
                                  >
                                    Confirm Remove
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    onClick={() => setConfirmRemoveMemberId(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-danger-outline btn-sm"
                                  onClick={() =>
                                    setConfirmRemoveMemberId(member.user_id)
                                  }
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}
