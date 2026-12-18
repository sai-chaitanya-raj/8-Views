import { useState, useEffect, useCallback } from 'react';
import {
  fetchHierarchyTree,
  fetchUserHierarchyProfile,
  fetchDirectReports,
  assignReportingManager,
  changeReportingManager,
  removeReportingManager,
  updateMemberJobTitle,
  reassignDirectReports,
} from '../api/hierarchyApi';
import { fetchDepartments, fetchTeams } from '../api/orgApi';
import {
  PERMISSION_KEYS,
  ROLE_LIST,
  ROLES,
  hasPermission,
} from '../utils/permissions';

function TreeNodeItem({
  node,
  depth = 0,
  expandedIds,
  onToggleExpand,
  selectedUserId,
  onSelectUser,
}) {
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  const isExpanded = expandedIds.has(node.membership_id);
  const isSelected = selectedUserId === node.user_id;

  return (
    <div className="hierarchy-branch">
      <div
        className={`hierarchy-node-card${
          isSelected ? ' hierarchy-node-selected' : ''
        }`}
        style={{ marginLeft: `${Math.min(depth, 8) * 1.25}rem` }}
      >
        <div className="hierarchy-node-main">
          <div className="hierarchy-node-toggle-wrap">
            {hasChildren ? (
              <button
                type="button"
                className="btn-secondary btn-sm hierarchy-toggle-btn"
                onClick={() => onToggleExpand(node.membership_id)}
                aria-expanded={isExpanded}
                aria-label={
                  isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`
                }
              >
                {isExpanded ? '−' : '+'}
              </button>
            ) : (
              <span className="hierarchy-leaf-dot" aria-hidden="true" />
            )}
          </div>

          <div className="hierarchy-node-info">
            <div className="client-title-row">
              <strong>{node.name}</strong>
              {node.job_title && (
                <span className="badge badge-todo">{node.job_title}</span>
              )}
              <span className="badge badge-role">{node.role}</span>
              <span
                className={`badge ${
                  node.status === 'ACTIVE' ? 'badge-active' : 'badge-overdue'
                }`}
              >
                {node.status}
              </span>
              {node.direct_reports_count > 0 && (
                <span className="badge badge-paused">
                  {node.direct_reports_count}{' '}
                  {node.direct_reports_count === 1 ? 'report' : 'reports'}
                </span>
              )}
            </div>
            <div className="task-meta">
              {node.departments?.length > 0 && (
                <span>
                  Depts: {node.departments.map((d) => d.name).join(', ')}
                </span>
              )}
              {node.teams?.length > 0 && (
                <span>Teams: {node.teams.map((t) => t.name).join(', ')}</span>
              )}
            </div>
          </div>
        </div>

        <div className="card-actions">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => onSelectUser(node.user_id)}
          >
            Inspect
          </button>
        </div>
      </div>

      {hasChildren && isExpanded && (
        <div className="hierarchy-children">
          {node.children.map((child) => (
            <TreeNodeItem
              key={child.membership_id}
              node={child}
              depth={depth + 1}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              selectedUserId={selectedUserId}
              onSelectUser={onSelectUser}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function HierarchyPage({ user }) {
  const canManage = hasPermission(user, PERMISSION_KEYS.HIERARCHY_MANAGE);
  const canAssign = hasPermission(user, PERMISSION_KEYS.REPORTING_MANAGER_ASSIGN);
  const canChange = hasPermission(user, PERMISSION_KEYS.REPORTING_MANAGER_CHANGE);
  const canRemove = hasPermission(user, PERMISSION_KEYS.REPORTING_MANAGER_REMOVE);
  const isEmployee = user?.role === ROLES.EMPLOYEE;

  const [nodes, setNodes] = useState([]);
  const [tree, setTree] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [teams, setTeams] = useState([]);

  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [jobTitleFilter, setJobTitleFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const [selectedUserId, setSelectedUserId] = useState('');
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [reports, setReports] = useState([]);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportsPagination, setReportsPagination] = useState({
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });

  const [managerChoice, setManagerChoice] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [jobTitleDraft, setJobTitleDraft] = useState('');
  const [reassignTargetId, setReassignTargetId] = useState('');

  const loadFilters = useCallback(async () => {
    try {
      const [deptRes, teamRes] = await Promise.all([
        fetchDepartments({ limit: 100 }),
        fetchTeams({ limit: 100 }),
      ]);
      setDepartments(deptRes.data || []);
      setTeams(teamRes.data || []);
    } catch {
    }
  }, []);

  const loadTree = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchHierarchyTree({
        search: search.trim() || undefined,
        department_id: departmentFilter || undefined,
        team_id: teamFilter || undefined,
        role: roleFilter || undefined,
        job_title: jobTitleFilter.trim() || undefined,
      });
      const data = res.data || {};
      const nextNodes = data.nodes || [];
      setNodes(nextNodes);
      setTree(data.tree || []);
      setTruncated(Boolean(data.truncated));
      setExpandedIds(new Set(nextNodes.map((n) => n.membership_id)));
    } catch (err) {
      setNodes([]);
      setTree([]);
      setError(err.message || 'Failed to load reporting hierarchy.');
    } finally {
      setLoading(false);
    }
  }, [search, departmentFilter, teamFilter, roleFilter, jobTitleFilter]);

  useEffect(() => {
    loadFilters();
  }, [loadFilters]);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  const loadProfile = useCallback(async (userId, pageNum = 1) => {
    if (!userId) return;
    setSelectedUserId(userId);
    setProfileLoading(true);
    setProfileError('');
    setActionError('');
    setConfirmAction(null);
    try {
      const [profileRes, reportsRes] = await Promise.all([
        fetchUserHierarchyProfile(userId),
        fetchDirectReports(userId, { page: pageNum, limit: 10 }),
      ]);
      const data = profileRes.data;
      setProfile(data || null);
      setManagerChoice(data?.direct_manager?.user_id || '');
      setJobTitleDraft(data?.employee?.job_title || '');
      setReports(reportsRes.data || []);
      if (reportsRes.pagination) {
        setReportsPagination(reportsRes.pagination);
      }
      setReportsPage(pageNum);
    } catch (err) {
      setProfileError(err.message || 'Failed to load employee hierarchy profile.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const handleToggleExpand = (membershipId) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(membershipId)) {
        next.delete(membershipId);
      } else {
        next.add(membershipId);
      }
      return next;
    });
  };

  const handleExecuteManagerChange = async () => {
    if (!profile?.employee) return;
    const empId = profile.employee.user_id;
    const hasExisting = Boolean(profile.direct_manager);
    if (!managerChoice) {
      setActionError('Please choose a reporting manager.');
      return;
    }

    setActionBusy(true);
    setActionError('');
    setFeedback('');
    try {
      if (hasExisting) {
        await changeReportingManager(empId, managerChoice);
        setFeedback('Reporting manager updated.');
      } else {
        await assignReportingManager(empId, managerChoice);
        setFeedback('Reporting manager assigned.');
      }
      setConfirmAction(null);
      await Promise.all([loadTree(), loadProfile(empId, 1)]);
    } catch (err) {
      setActionError(err.message || 'Failed to update reporting manager.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleExecuteRemoveManager = async () => {
    if (!profile?.employee) return;
    const empId = profile.employee.user_id;
    setActionBusy(true);
    setActionError('');
    setFeedback('');
    try {
      await removeReportingManager(empId);
      setFeedback('Reporting relationship removed.');
      setConfirmAction(null);
      await Promise.all([loadTree(), loadProfile(empId, 1)]);
    } catch (err) {
      setActionError(err.message || 'Failed to remove reporting relationship.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveJobTitle = async (e) => {
    e.preventDefault();
    if (!profile?.employee) return;
    const empId = profile.employee.user_id;
    setActionBusy(true);
    setActionError('');
    setFeedback('');
    try {
      await updateMemberJobTitle(empId, jobTitleDraft.trim() || null);
      setFeedback('Job title updated.');
      await Promise.all([loadTree(), loadProfile(empId, reportsPage)]);
    } catch (err) {
      setActionError(err.message || 'Failed to update job title.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReassignReports = async () => {
    if (!profile?.employee) return;
    const empId = profile.employee.user_id;
    setActionBusy(true);
    setActionError('');
    setFeedback('');
    try {
      const res = await reassignDirectReports(empId, reassignTargetId || null);
      setFeedback(
        `Reassigned ${res.data?.reassignedCount ?? 0} direct report(s).`
      );
      setConfirmAction(null);
      setReassignTargetId('');
      await Promise.all([loadTree(), loadProfile(empId, 1)]);
    } catch (err) {
      setActionError(err.message || 'Failed to reassign direct reports.');
    } finally {
      setActionBusy(false);
    }
  };

  const eligibleManagers = nodes.filter(
    (n) =>
      n.status === 'ACTIVE' &&
      (n.role === ROLES.ADMIN || n.role === ROLES.MANAGER) &&
      n.user_id !== profile?.employee?.user_id
  );

  const hasFilters =
    search || departmentFilter || teamFilter || roleFilter || jobTitleFilter;

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Organization Hierarchy</h1>
          <p className="subtitle">
            View unlimited management levels, reporting chains, departments, and
            teams across your agency.
          </p>
        </div>
        <div className="card-actions">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() =>
              setExpandedIds(new Set(nodes.map((n) => n.membership_id)))
            }
          >
            Expand All
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setExpandedIds(new Set())}
          >
            Collapse All
          </button>
          {isEmployee && user?.id && (
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => loadProfile(user.id, 1)}
            >
              My Reporting Chain
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="alert alert-success" role="status">
          <span>{feedback}</span>
        </div>
      )}

      {truncated && (
        <div className="alert alert-error" role="status">
          Showing bounded hierarchy results. Use search or filters to narrow
          down large organizations.
        </div>
      )}

      <div className="toolbar">
        <input
          type="search"
          className="search-input"
          placeholder="Search by employee or job title..."
          aria-label="Search hierarchy"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!isEmployee && (
          <>
            <select
              className="status-select"
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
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
              aria-label="Filter by team"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
            >
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              className="status-select"
              aria-label="Filter by agency role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">All roles</option>
              {ROLE_LIST.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="search"
              className="search-input"
              placeholder="Filter by job title..."
              aria-label="Filter by job title"
              value={jobTitleFilter}
              onChange={(e) => setJobTitleFilter(e.target.value)}
            />
          </>
        )}
        {hasFilters && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              setSearch('');
              setDepartmentFilter('');
              setTeamFilter('');
              setRoleFilter('');
              setJobTitleFilter('');
            }}
          >
            Clear Filters
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={loadTree}
          >
            Retry
          </button>
        </div>
      )}

      <div className="hierarchy-layout">
        <div className="hierarchy-tree-column">
          {loading ? (
            <div className="state-box" aria-live="polite">
              Loading organization hierarchy...
            </div>
          ) : tree.length === 0 ? (
            <div className="state-box">
              <p>
                {hasFilters
                  ? 'No employees match the selected hierarchy filters.'
                  : 'No hierarchy members found yet.'}
              </p>
            </div>
          ) : (
            <div className="hierarchy-tree-list">
              {tree.map((rootNode) => (
                <TreeNodeItem
                  key={rootNode.membership_id}
                  node={rootNode}
                  depth={0}
                  expandedIds={expandedIds}
                  onToggleExpand={handleToggleExpand}
                  selectedUserId={selectedUserId}
                  onSelectUser={(uid) => loadProfile(uid, 1)}
                />
              ))}
            </div>
          )}
        </div>

        {(profileLoading || profileError || profile) && (
          <aside className="inline-form-card hierarchy-profile-panel">
            <div className="overview-panel-header">
              <h3>
                {profile?.employee
                  ? `${profile.employee.name} — Profile`
                  : 'Employee Hierarchy Profile'}
              </h3>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => {
                  setProfile(null);
                  setSelectedUserId('');
                  setProfileError('');
                }}
              >
                Close
              </button>
            </div>

            {profileLoading ? (
              <div className="state-box">Loading employee profile...</div>
            ) : profileError ? (
              <div className="alert alert-error" role="alert">
                {profileError}
              </div>
            ) : (
              profile?.employee && (
                <div className="org-detail-columns">
                  {actionError && (
                    <div className="alert alert-error" role="alert">
                      {actionError}
                    </div>
                  )}

                  <dl className="overview-client-dl">
                    <div>
                      <dt>Job Title</dt>
                      <dd>{profile.employee.job_title || 'Unassigned'}</dd>
                    </div>
                    <div>
                      <dt>Agency Role</dt>
                      <dd>{profile.employee.role}</dd>
                    </div>
                    <div>
                      <dt>Direct Manager</dt>
                      <dd>
                        {profile.direct_manager
                          ? `${profile.direct_manager.name}${
                              profile.direct_manager.job_title
                                ? ` (${profile.direct_manager.job_title})`
                                : ''
                            }`
                          : 'None (Root / Top Level)'}
                      </dd>
                    </div>
                    <div>
                      <dt>Departments</dt>
                      <dd>
                        {profile.employee.departments?.length > 0
                          ? profile.employee.departments
                              .map((d) => d.name)
                              .join(', ')
                          : 'None'}
                      </dd>
                    </div>
                    <div>
                      <dt>Teams</dt>
                      <dd>
                        {profile.employee.teams?.length > 0
                          ? profile.employee.teams.map((t) => t.name).join(', ')
                          : 'None'}
                      </dd>
                    </div>
                  </dl>

                  <div>
                    <h4 className="org-subheading">Full Reporting Chain</h4>
                    <div className="hierarchy-chain">
                      {(profile.reporting_chain || []).map((item, idx) => (
                        <span key={item.membership_id} className="hierarchy-chain-step">
                          {idx > 0 && <span aria-hidden="true"> → </span>}
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => loadProfile(item.user_id, 1)}
                          >
                            {item.name}
                            {item.job_title ? ` (${item.job_title})` : ''}
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  {canManage && (
                    <form onSubmit={handleSaveJobTitle} className="org-subsection">
                      <h4>Update Job Title</h4>
                      <div className="toolbar">
                        <input
                          type="text"
                          className="search-input"
                          value={jobTitleDraft}
                          onChange={(e) => setJobTitleDraft(e.target.value)}
                          placeholder="e.g. Senior Backend Manager"
                          aria-label="Job title input"
                        />
                        <button
                          type="submit"
                          className="btn-primary btn-sm"
                          disabled={actionBusy}
                        >
                          Save Title
                        </button>
                      </div>
                    </form>
                  )}

                  {(canAssign || canChange || canRemove) && (
                    <div className="org-subsection">
                      <h4>Reporting Manager Controls</h4>
                      <div className="toolbar">
                        <select
                          className="status-select"
                          value={managerChoice}
                          onChange={(e) => setManagerChoice(e.target.value)}
                          aria-label="Select reporting manager"
                        >
                          <option value="">Choose manager...</option>
                          {eligibleManagers.map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.name} ({m.role}
                              {m.job_title ? ` — ${m.job_title}` : ''})
                            </option>
                          ))}
                        </select>

                        {confirmAction === 'save-manager' ? (
                          <>
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={actionBusy}
                              onClick={handleExecuteManagerChange}
                            >
                              Confirm Manager
                            </button>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => setConfirmAction(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={!managerChoice || actionBusy}
                            onClick={() => setConfirmAction('save-manager')}
                          >
                            {profile.direct_manager
                              ? 'Change Manager'
                              : 'Assign Manager'}
                          </button>
                        )}

                        {profile.direct_manager && canRemove && (
                          confirmAction === 'remove-manager' ? (
                            <>
                              <button
                                type="button"
                                className="btn-danger-outline btn-sm"
                                disabled={actionBusy}
                                onClick={handleExecuteRemoveManager}
                              >
                                Confirm Remove Manager
                              </button>
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => setConfirmAction(null)}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn-danger-outline btn-sm"
                              disabled={actionBusy}
                              onClick={() => setConfirmAction('remove-manager')}
                            >
                              Remove Manager
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {canChange && reports.length > 0 && (
                    <div className="org-subsection">
                      <h4>Reassign Direct Reports</h4>
                      <div className="toolbar">
                        <select
                          className="status-select"
                          value={reassignTargetId}
                          onChange={(e) => setReassignTargetId(e.target.value)}
                          aria-label="Reassign direct reports target"
                        >
                          <option value="">Promote reports to Root</option>
                          {eligibleManagers.map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.name} ({m.role})
                            </option>
                          ))}
                        </select>
                        {confirmAction === 'reassign-reports' ? (
                          <>
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              disabled={actionBusy}
                              onClick={handleReassignReports}
                            >
                              Confirm Reassign All
                            </button>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => setConfirmAction(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => setConfirmAction('reassign-reports')}
                          >
                            Reassign All Reports
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="org-subsection">
                    <h4>
                      Direct Reports ({reportsPagination.total})
                    </h4>
                    {reports.length === 0 ? (
                      <p className="subtitle">No direct reports.</p>
                    ) : (
                      <>
                        <div className="card-list">
                          {reports.map((rep) => (
                            <div key={rep.membership_id} className="task-card">
                              <div className="task-info">
                                <div className="client-title-row">
                                  <strong>{rep.name}</strong>
                                  {rep.job_title && (
                                    <span className="badge badge-todo">
                                      {rep.job_title}
                                    </span>
                                  )}
                                  <span className="badge badge-role">
                                    {rep.role}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onClick={() => loadProfile(rep.user_id, 1)}
                              >
                                View
                              </button>
                            </div>
                          ))}
                        </div>
                        {reportsPagination.totalPages > 1 && (
                          <div className="pagination-bar">
                            <span>
                              Page {reportsPagination.page} of{' '}
                              {reportsPagination.totalPages}
                            </span>
                            <div className="pagination-actions">
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                disabled={!reportsPagination.hasPrev}
                                onClick={() =>
                                  loadProfile(
                                    profile.employee.user_id,
                                    reportsPage - 1
                                  )
                                }
                              >
                                Previous
                              </button>
                              <button
                                type="button"
                                className="btn-secondary btn-sm"
                                disabled={!reportsPagination.hasNext}
                                onClick={() =>
                                  loadProfile(
                                    profile.employee.user_id,
                                    reportsPage + 1
                                  )
                                }
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
