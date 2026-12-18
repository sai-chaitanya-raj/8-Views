import { useState, useEffect, useCallback } from 'react';
import {
  fetchClientOwner,
  setClientOwner,
  removeClientOwner,
  fetchMyClientAccess,
  fetchClientAccessUsers,
  grantClientAccess,
  updateClientAccessLevel,
  revokeClientAccess,
  fetchClientTeams,
  assignTeamToClient,
  removeTeamFromClient,
} from '../api/clientsApi';
import { fetchAgencyUsers } from '../api/authApi';
import { fetchTeams } from '../api/orgApi';
import {
  PERMISSION_KEYS,
  CLIENT_ACCESS_LEVELS,
  CLIENT_ACCESS_LEVEL_LIST,
  hasPermission,
} from '../utils/permissions';

const ACCESS_SOURCE_LABELS = {
  AGENCY_ADMIN: 'Agency Admin',
  AGENCY_MANAGER: 'Agency Manager',
  AGENCY_VIEWER: 'Agency Viewer (Read-only)',
  PRIMARY_OWNER: 'Primary Client Owner',
  DIRECT_ACCESS: 'Direct Client Access',
  TEAM_ACCESS: 'Assigned Team (VIEW)',
  TASK_ASSIGNMENT: 'Task Assignment (VIEW)',
};

const normalizeMembershipStatus = (member) =>
  String(member?.membership_status ?? member?.status ?? '').toUpperCase();

const normalizeMemberRole = (member) =>
  String(member?.role || '').toUpperCase();

export default function ClientAccessTab({ client, user, onClientUpdated }) {
  const [ownerInfo, setOwnerInfo] = useState(null);
  const [myAccess, setMyAccess] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [accessStatusFilter, setAccessStatusFilter] = useState('ACTIVE');
  const [clientTeams, setClientTeams] = useState([]);
  const [agencyUsers, setAgencyUsers] = useState([]);
  const [agencyTeams, setAgencyTeams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedOwnerId, setSelectedOwnerId] = useState('');
  const [grantUserId, setGrantUserId] = useState('');
  const [grantLevel, setGrantLevel] = useState(CLIENT_ACCESS_LEVELS.VIEW);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canManageOwnership = hasPermission(
    user,
    PERMISSION_KEYS.CLIENT_OWNERSHIP_MANAGE
  );
  const canReadAgencyUsers = hasPermission(user, PERMISSION_KEYS.TEAM_READ);
  const canReadAgencyTeams = hasPermission(user, PERMISSION_KEYS.ORG_TEAM_READ);
  const canManageClientAccess =
    hasPermission(user, PERMISSION_KEYS.CLIENT_ACCESS_MANAGE) ||
    Boolean(myAccess?.can_manage_client);
  const canManageClientTeams =
    hasPermission(user, PERMISSION_KEYS.CLIENT_TEAM_ASSIGN) ||
    Boolean(myAccess?.can_manage_client);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const requests = [
      fetchClientOwner(client.id, { signal: controller.signal }),
      fetchMyClientAccess(client.id, { signal: controller.signal }),
      fetchClientAccessUsers(
        client.id,
        { status: accessStatusFilter, page: 1, limit: 50 },
        { signal: controller.signal }
      ),
      fetchClientTeams(client.id, { signal: controller.signal }),
      canReadAgencyUsers ? fetchAgencyUsers() : Promise.resolve({ data: [] }),
      canReadAgencyTeams ? fetchTeams({ status: 'ACTIVE', limit: 100 }) : Promise.resolve({ data: [] }),
    ];

    Promise.all(requests)
      .then(
        ([ownerRes, myAccessRes, accessRes, teamsRes, usersRes, orgTeamsRes]) => {
          if (!active) return;
          const nextOwner = ownerRes?.data || null;
          setOwnerInfo(nextOwner);
          setSelectedOwnerId(nextOwner?.owner_user_id || '');
          setMyAccess(myAccessRes?.data || null);
          setMemberships(accessRes?.data || []);
          setClientTeams(teamsRes?.data || []);
          const rawUsers = Array.isArray(usersRes?.data)
            ? usersRes.data
            : Array.isArray(usersRes)
            ? usersRes
            : [];
          setAgencyUsers(rawUsers);
          setAgencyTeams(orgTeamsRes?.data || []);
          setError('');
        }
      )
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setError(err.message || 'Failed to load client ownership and access.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [client.id, accessStatusFilter, reloadTick, canReadAgencyUsers, canReadAgencyTeams]);

  const refreshData = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  const handleAssignOwner = async (e) => {
    e.preventDefault();
    if (!selectedOwnerId) {
      setActionError('Select a user to assign as primary owner.');
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      const res = await setClientOwner(client.id, selectedOwnerId);
      setFeedback('Primary client owner updated.');
      if (res?.data?.client && onClientUpdated) {
        onClientUpdated(res.data.client);
      }
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to update primary owner.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveOwner = async () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm('Remove the primary owner from this client?')
    ) {
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      const res = await removeClientOwner(client.id);
      setFeedback('Primary client owner removed.');
      if (res?.data?.client && onClientUpdated) {
        onClientUpdated(res.data.client);
      }
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to remove primary owner.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGrantAccess = async (e) => {
    e.preventDefault();
    if (!grantUserId) {
      setActionError('Select an agency member to grant client access.');
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      await grantClientAccess(client.id, {
        user_id: grantUserId,
        access_level: grantLevel,
      });
      setGrantUserId('');
      setGrantLevel(CLIENT_ACCESS_LEVELS.VIEW);
      setFeedback('Client user access granted.');
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to grant client access.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangeAccessLevel = async (targetUserId, nextLevel) => {
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      await updateClientAccessLevel(client.id, targetUserId, nextLevel);
      setFeedback('Client access level updated.');
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to update client access level.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeAccess = async (targetUserId, userName) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Revoke ${userName || 'this user'}'s direct access to ${client.name}?`)
    ) {
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      await revokeClientAccess(client.id, targetUserId);
      setFeedback('Client user access revoked.');
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to revoke client access.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignTeam = async (e) => {
    e.preventDefault();
    if (!selectedTeamId) {
      setActionError('Select an active team to assign to this client.');
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      await assignTeamToClient(client.id, selectedTeamId);
      setSelectedTeamId('');
      setFeedback('Team assigned to client.');
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to assign team.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveTeam = async (teamId, teamName) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Remove team "${teamName}" from ${client.name}?`)
    ) {
      return;
    }
    setSubmitting(true);
    setActionError('');
    setFeedback('');
    try {
      await removeTeamFromClient(client.id, teamId);
      setFeedback('Team removed from client.');
      refreshData();
    } catch (err) {
      setActionError(err.message || 'Failed to remove team.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="workspace-tab-panel" aria-live="polite" aria-busy="true">
        <div className="state-box">Loading client ownership and access...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="workspace-tab-panel">
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={handleRetry}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const activeUsers = agencyUsers.filter(
    (u) => normalizeMembershipStatus(u) === 'ACTIVE'
  );
  const eligibleOwnerUsers = activeUsers.filter(
    (u) => normalizeMemberRole(u) !== 'VIEWER'
  );
  const assignedTeamIds = new Set(clientTeams.map((t) => t.team_id));
  const unassignedActiveTeams = agencyTeams.filter(
    (t) => t.status === 'ACTIVE' && !assignedTeamIds.has(t.id)
  );
  const owner = ownerInfo?.owner || null;

  return (
    <div className="workspace-tab-panel access-tab">
      {feedback && (
        <div className="alert alert-success" role="status">
          {feedback}
        </div>
      )}
      {actionError && (
        <div className="alert alert-error" role="alert">
          {actionError}
        </div>
      )}

      {myAccess && (
        <section className="inline-form-card overview-panel">
          <div className="overview-panel-header">
            <h3>Your Access Summary</h3>
            <span className={`badge badge-access-${myAccess.effective_access_level?.toLowerCase()}`}>
              {myAccess.effective_access_level}
            </span>
          </div>
          <div className="access-sources-row">
            {myAccess.sources?.map((src) => (
              <span key={src} className="badge badge-neutral">
                {ACCESS_SOURCE_LABELS[src] || src}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="inline-form-card overview-panel">
        <div className="overview-panel-header">
          <h3>Primary Client Owner</h3>
          {canManageOwnership && owner && (
            <button
              type="button"
              className="btn-danger-outline btn-sm"
              disabled={submitting}
              onClick={handleRemoveOwner}
            >
              Remove Owner
            </button>
          )}
        </div>

        {owner ? (
          <div className="owner-summary-card">
            <div className="owner-summary-main">
              <strong>{owner.name}</strong>
              {owner.job_title && (
                <span className="badge badge-neutral">{owner.job_title}</span>
              )}
              {owner.role && (
                <span className="badge badge-role">{owner.role}</span>
              )}
              {owner.membership_status === 'SUSPENDED' && (
                <span className="badge badge-overdue">Suspended</span>
              )}
            </div>
            <div className="task-meta">
              <span>Email: {owner.email}</span>
              <span>Department: {owner.department?.name || 'Unassigned'}</span>
              <span>
                Teams:{' '}
                {owner.teams?.length > 0
                  ? owner.teams.map((t) => t.name).join(', ')
                  : 'None'}
              </span>
            </div>
          </div>
        ) : (
          <p className="muted">No primary owner assigned to this client yet.</p>
        )}

        {canManageOwnership && canReadAgencyUsers && (
          <>
            <form className="inline-action-row" onSubmit={handleAssignOwner}>
              <select
                className="status-select"
                aria-label="Select primary client owner"
                value={selectedOwnerId}
                onChange={(e) => setSelectedOwnerId(e.target.value)}
                disabled={eligibleOwnerUsers.length === 0 || submitting}
              >
                <option value="">Select primary owner...</option>
                {eligibleOwnerUsers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.role}
                    {member.job_title ? ` · ${member.job_title}` : ''})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="btn-primary btn-sm"
                disabled={submitting || !selectedOwnerId}
              >
                {owner ? 'Change Owner' : 'Assign Owner'}
              </button>
            </form>
            {eligibleOwnerUsers.length === 0 && (
              <p className="muted">
                No active non-viewer agency members are available to assign as primary owner.
              </p>
            )}
          </>
        )}
      </section>

      <section className="inline-form-card overview-panel">
        <div className="overview-panel-header">
          <h3>Authorized Users ({memberships.length})</h3>
          <select
            className="status-select"
            aria-label="Filter client access records"
            value={accessStatusFilter}
            onChange={(e) => setAccessStatusFilter(e.target.value)}
          >
            <option value="ACTIVE">Active Access</option>
            <option value="REVOKED">Revoked History</option>
            <option value="ALL">All Records</option>
          </select>
        </div>

        {canManageClientAccess && canReadAgencyUsers && (
          <form className="inline-action-row" onSubmit={handleGrantAccess}>
            <select
              className="status-select"
              aria-label="Select user to grant client access"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
            >
              <option value="">Select employee or member...</option>
              {activeUsers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} ({member.role})
                </option>
              ))}
            </select>
            <select
              className="status-select"
              aria-label="Select access level"
              value={grantLevel}
              onChange={(e) => setGrantLevel(e.target.value)}
            >
              {CLIENT_ACCESS_LEVEL_LIST.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={submitting || !grantUserId}
            >
              Grant Access
            </button>
          </form>
        )}

        {memberships.length === 0 ? (
          <p className="muted">No direct user access memberships match this view.</p>
        ) : (
          <div className="workload-list">
            {memberships.map((m) => (
              <div key={m.id} className="workload-row">
                <div>
                  <div className="client-title-row">
                    <strong>{m.user?.name || `User #${m.user_id}`}</strong>
                    <span className={`badge badge-access-${m.access_level.toLowerCase()}`}>
                      {m.access_level}
                    </span>
                    <span
                      className={`badge ${
                        m.status === 'ACTIVE' ? 'badge-active' : 'badge-overdue'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                  <div className="task-meta">
                    <span>{m.user?.email}</span>
                    {m.user?.role && <span>Role: {m.user.role}</span>}
                    {m.user?.job_title && <span>Title: {m.user.job_title}</span>}
                  </div>
                </div>
                {canManageClientAccess && m.status === 'ACTIVE' && (
                  <div className="card-actions">
                    <select
                      className="status-select"
                      aria-label={`Access level for ${m.user?.name || m.user_id}`}
                      value={m.access_level}
                      disabled={submitting}
                      onChange={(e) =>
                        handleChangeAccessLevel(m.user_id, e.target.value)
                      }
                    >
                      {CLIENT_ACCESS_LEVEL_LIST.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-danger-outline btn-sm"
                      disabled={submitting}
                      onClick={() => handleRevokeAccess(m.user_id, m.user?.name)}
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="inline-form-card overview-panel">
        <div className="overview-panel-header">
          <h3>Assigned Teams ({clientTeams.length})</h3>
        </div>
        <p className="muted">
          Active members of assigned active teams automatically receive read-only VIEW access to this client.
        </p>

        {canManageClientTeams && canReadAgencyTeams && (
          <form className="inline-action-row" onSubmit={handleAssignTeam}>
            <select
              className="status-select"
              aria-label="Select team to assign to client"
              value={selectedTeamId}
              onChange={(e) => setSelectedTeamId(e.target.value)}
            >
              <option value="">Select active team...</option>
              {unassignedActiveTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.department?.name ? ` (${t.department.name})` : ''}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={submitting || !selectedTeamId}
            >
              Assign Team
            </button>
          </form>
        )}

        {clientTeams.length === 0 ? (
          <p className="muted">No teams are currently assigned to this client.</p>
        ) : (
          <div className="workload-list">
            {clientTeams.map((assignment) => (
              <div key={assignment.id} className="workload-row">
                <div>
                  <div className="client-title-row">
                    <strong>{assignment.team.name}</strong>
                    {assignment.team.department && (
                      <span className="badge badge-neutral">
                        {assignment.team.department.name}
                      </span>
                    )}
                    <span
                      className={`badge ${
                        assignment.team.status === 'ACTIVE'
                          ? 'badge-active'
                          : 'badge-overdue'
                      }`}
                    >
                      {assignment.team.status}
                    </span>
                  </div>
                  <div className="task-meta">
                    <span>
                      Managers:{' '}
                      {assignment.team.managers?.length > 0
                        ? assignment.team.managers.map((m) => m.name).join(', ')
                        : 'None'}
                    </span>
                    <span>
                      Active Members: {assignment.team.active_member_count}
                      {assignment.team.members?.length > 0
                        ? ` (${assignment.team.members.map((m) => m.name).join(', ')})`
                        : ''}
                    </span>
                  </div>
                </div>
                {canManageClientTeams && (
                  <div className="card-actions">
                    <button
                      type="button"
                      className="btn-danger-outline btn-sm"
                      disabled={submitting}
                      onClick={() =>
                        handleRemoveTeam(assignment.team_id, assignment.team.name)
                      }
                    >
                      Remove Team
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
