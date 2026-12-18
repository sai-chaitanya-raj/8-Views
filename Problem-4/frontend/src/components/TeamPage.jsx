import { useState, useEffect, useCallback } from 'react';
import {
  fetchAgencyUsers,
  createAgencyUser,
  updateMemberRole,
  updateMemberStatus,
} from '../api/authApi';
import { isStrongPassword } from '../utils/validation';
import {
  ROLE_LIST,
  PERMISSION_KEYS,
  hasPermission,
} from '../utils/permissions';

export default function TeamPage({ currentUser }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('EMPLOYEE');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [autofillLocked, setAutofillLocked] = useState(true);

  const canInvite = hasPermission(currentUser, PERMISSION_KEYS.TEAM_INVITE);
  const canUpdateRole = hasPermission(
    currentUser,
    PERMISSION_KEYS.TEAM_ROLE_UPDATE
  );
  const canSuspend = hasPermission(currentUser, PERMISSION_KEYS.TEAM_SUSPEND);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetchAgencyUsers();
      setUsers(response.data || []);
    } catch (err) {
      setError(err.message || 'Failed to load agency team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!isStrongPassword(password)) {
      setCreateError(
        'Password must be 8–100 characters and include at least one letter and one number.'
      );
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      await createAgencyUser({
        name: name.trim(),
        email: email.trim(),
        password,
        role,
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('EMPLOYEE');
      await loadUsers();
    } catch (err) {
      setCreateError(err.message || 'Failed to create member.');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (userId, nextRole) => {
    setBusyId(userId);
    setError('');
    try {
      await updateMemberRole(userId, nextRole);
      await loadUsers();
    } catch (err) {
      setError(err.message || 'Failed to update role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusToggle = async (member) => {
    const nextStatus =
      member.membership_status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    setBusyId(member.id);
    setError('');
    try {
      await updateMemberStatus(member.id, nextStatus);
      await loadUsers();
    } catch (err) {
      setError(err.message || 'Failed to update membership status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Team & Roles</h1>
          <p className="subtitle">
            Manage agency members, roles, and active memberships.
          </p>
        </div>
      </div>

      {canInvite && (
        <form
          onSubmit={handleCreateUser}
          className="inline-form-card"
          autoComplete="off"
        >
          {createError && (
            <div className="alert alert-error" role="alert">
              {createError}
            </div>
          )}
          <div className="team-form-grid">
            <label className="form-field">
              <span>Name *</span>
              <input
                type="text"
                name="invite_member_name"
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Member name"
                required
              />
            </label>
            <label className="form-field">
              <span>Email *</span>
              <input
                type="email"
                name="invite_member_email"
                autoComplete="off"
                readOnly={autofillLocked}
                onFocus={() => setAutofillLocked(false)}
                onMouseDown={() => setAutofillLocked(false)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="member@agency.com"
                required
              />
            </label>
            <label className="form-field">
              <span>Temporary Password *</span>
              <input
                type="password"
                name="invite_member_temp_password"
                autoComplete="new-password"
                readOnly={autofillLocked}
                onFocus={() => setAutofillLocked(false)}
                onMouseDown={() => setAutofillLocked(false)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 characters"
                required
                minLength={8}
              />
            </label>
            <label className="form-field">
              <span>Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLE_LIST.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn-primary" disabled={creating}>
              {creating ? 'Adding...' : '+ Add Member'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={loadUsers}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="state-box">Loading team members...</div>
      ) : (
        <div className="card-list">
          {users.map((member) => {
            const isSelf = member.id === currentUser?.id;
            const isSuspended = member.membership_status === 'SUSPENDED';

            return (
              <div key={member.id} className="task-card">
                <div className="task-info">
                  <div className="client-title-row">
                    <h3>{member.name}</h3>
                    <span className="badge badge-role">{member.role}</span>
                    <span
                      className={`badge ${
                        isSuspended ? 'badge-overdue' : 'badge-active'
                      }`}
                    >
                      {member.membership_status || 'ACTIVE'}
                    </span>
                    <span className="badge badge-todo">
                      {member.email_verified ? 'Verified' : 'Unverified'}
                    </span>
                  </div>
                  <div className="task-meta">
                    <span>{member.email}</span>
                  </div>
                </div>

                {(canUpdateRole || canSuspend) && !isSelf && (
                  <div className="card-actions">
                    {canUpdateRole && !isSelf && (
                      <select
                        className="status-select"
                        value={member.role}
                        disabled={busyId === member.id}
                        onChange={(e) =>
                          handleRoleChange(member.id, e.target.value)
                        }
                        aria-label={`Role for ${member.name}`}
                      >
                        {ROLE_LIST.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    )}
                    {canSuspend && !isSelf && (
                      <button
                        type="button"
                        className={
                          isSuspended ? 'btn-secondary' : 'btn-danger-outline'
                        }
                        disabled={busyId === member.id}
                        onClick={() => handleStatusToggle(member)}
                      >
                        {isSuspended ? 'Activate' : 'Suspend'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
