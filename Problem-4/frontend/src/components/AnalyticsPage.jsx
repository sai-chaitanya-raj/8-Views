import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchAnalyticsFilters,
  fetchAgencyAnalytics,
  fetchTaskPerformanceAnalytics,
  fetchDepartmentAnalytics,
  fetchTeamAnalytics,
  fetchEmployeeAnalytics,
  fetchEmployeeAnalyticsById,
  fetchClientAnalytics,
  fetchClientAnalyticsById,
} from '../api/analyticsApi';
import { PERMISSION_KEYS, ROLES, hasPermission } from '../utils/permissions';
import {
  DistributionBarChart,
  AnalyticsTaskListCard,
} from './AnalyticsCharts';

const STATUS_COLORS = {
  todo: '#64748b',
  in_progress: '#2563eb',
  done: '#16a34a',
};

const PRIORITY_COLORS = {
  high: '#dc2626',
  medium: '#d97706',
  low: '#0284c7',
};

const INITIAL_FILTERS = {
  start_date: '',
  end_date: '',
  due_soon_days: '7',
  department_id: '',
  team_id: '',
  client_id: '',
  assigned_to: '',
  status: '',
  priority: '',
  search: '',
  page: 1,
};

function formatAvgHours(summary) {
  if (
    summary?.avgCompletionHours === null ||
    summary?.avgCompletionHours === undefined
  ) {
    return 'Unavailable';
  }
  return `${summary.avgCompletionHours}h`;
}

export default function AnalyticsPage({ user, onOpenClient }) {
  const canViewAgency = hasPermission(user, PERMISSION_KEYS.ANALYTICS_AGENCY_READ);
  const canViewEmployees = user?.role !== ROLES.VIEWER;
  const isEmployee = user?.role === ROLES.EMPLOYEE;

  const tabs = useMemo(() => {
    const list = [];
    if (canViewAgency) {
      list.push({ key: 'agency', label: 'Agency Overview' });
    }
    list.push({ key: 'performance', label: 'Task Performance' });
    list.push({ key: 'departments', label: 'Departments' });
    list.push({ key: 'teams', label: 'Teams' });
    if (canViewEmployees) {
      list.push({
        key: 'employees',
        label: isEmployee ? 'My Workload' : 'Employees',
      });
    }
    list.push({ key: 'clients', label: 'Clients' });
    return list;
  }, [canViewAgency, canViewEmployees, isEmployee]);

  const [activeTab, setActiveTab] = useState(
    canViewAgency ? 'agency' : 'performance'
  );
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [filterOptions, setFilterOptions] = useState({
    departments: [],
    teams: [],
    clients: [],
    employees: [],
  });
  const [data, setData] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchAnalyticsFilters({ signal: controller.signal })
      .then((res) => {
        if (res?.data) {
          setFilterOptions({
            departments: res.data.departments || [],
            teams: res.data.teams || [],
            clients: res.data.clients || [],
            employees: res.data.employees || [],
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [reloadTick]);

  const dateValidationError = useMemo(() => {
    if (filters.start_date && filters.end_date && filters.start_date > filters.end_date) {
      return 'Start date cannot be after end date.';
    }
    return '';
  }, [filters.start_date, filters.end_date]);

  useEffect(() => {
    if (dateValidationError) {
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    const requestParams = {
      ...(filters.start_date && { start_date: filters.start_date }),
      ...(filters.end_date && { end_date: filters.end_date }),
      ...(filters.due_soon_days && { due_soon_days: filters.due_soon_days }),
      ...(filters.department_id && { department_id: filters.department_id }),
      ...(filters.team_id && { team_id: filters.team_id }),
      ...(filters.client_id && { client_id: filters.client_id }),
      ...(filters.assigned_to && { assigned_to: filters.assigned_to }),
      ...(filters.status && { status: filters.status }),
      ...(filters.priority && { priority: filters.priority }),
      ...(filters.search && { search: filters.search }),
      page: filters.page,
      limit: 10,
    };

    let reqPromise;
    if (activeTab === 'agency') {
      reqPromise = fetchAgencyAnalytics(requestParams, {
        signal: controller.signal,
      });
    } else if (activeTab === 'performance') {
      reqPromise = fetchTaskPerformanceAnalytics(requestParams, {
        signal: controller.signal,
      });
    } else if (activeTab === 'departments') {
      reqPromise = fetchDepartmentAnalytics(requestParams, {
        signal: controller.signal,
      });
    } else if (activeTab === 'teams') {
      reqPromise = fetchTeamAnalytics(requestParams, {
        signal: controller.signal,
      });
    } else if (activeTab === 'employees') {
      reqPromise = fetchEmployeeAnalytics(requestParams, {
        signal: controller.signal,
      });
    } else {
      reqPromise = fetchClientAnalytics(requestParams, {
        signal: controller.signal,
      });
    }

    reqPromise
      .then((res) => {
        if (!active) return;
        setData(res?.data || null);
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setError(err.message || 'Failed to load analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [activeTab, filters, reloadTick, dateValidationError]);

  const handleFilterChange = useCallback((field, value) => {
    setLoading(true);
    setError('');
    setDetailData(null);
    setFilters((prev) => {
      const next = { ...prev, [field]: value, page: 1 };
      if (field === 'department_id' && value) {
        next.team_id = '';
      }
      return next;
    });
  }, []);

  const handleClearFilters = useCallback(() => {
    setLoading(true);
    setError('');
    setDetailData(null);
    setFilters(INITIAL_FILTERS);
  }, []);

  const handleInspectClient = useCallback(
    async (clientId) => {
      setDetailLoading(true);
      setError('');
      try {
        const res = await fetchClientAnalyticsById(clientId, {
          ...(filters.start_date && { start_date: filters.start_date }),
          ...(filters.end_date && { end_date: filters.end_date }),
          due_soon_days: filters.due_soon_days,
        });
        setDetailData({ type: 'client', payload: res?.data });
      } catch (err) {
        setError(err.message || 'Failed to load client analytics details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [filters.start_date, filters.end_date, filters.due_soon_days]
  );

  const handleInspectEmployee = useCallback(
    async (userId) => {
      setDetailLoading(true);
      setError('');
      try {
        const res = await fetchEmployeeAnalyticsById(userId, {
          ...(filters.start_date && { start_date: filters.start_date }),
          ...(filters.end_date && { end_date: filters.end_date }),
          due_soon_days: filters.due_soon_days,
        });
        setDetailData({ type: 'employee', payload: res?.data });
      } catch (err) {
        setError(err.message || 'Failed to load employee analytics details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [filters.start_date, filters.end_date, filters.due_soon_days]
  );

  const filteredTeamOptions = useMemo(() => {
    if (!filters.department_id) return filterOptions.teams;
    return filterOptions.teams.filter(
      (t) => t.department_id === filters.department_id
    );
  }, [filterOptions.teams, filters.department_id]);

  const showTaskCharts =
    activeTab === 'agency' || activeTab === 'performance';
  const displayedError = dateValidationError || error;
  const isBusy = !dateValidationError && loading;

  return (
    <section className="page-section">
      <div className="section-header">
        <div>
          <h1>Reporting &amp; Analytics</h1>
          <p className="subtitle">
            {canViewAgency
              ? 'Agency-wide progress, department throughput, team workloads, and client delivery metrics.'
              : 'Role-scoped task progress, team workload, and client reporting.'}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setLoading(true);
            setError('');
            setDetailData(null);
            setReloadTick((t) => t + 1);
          }}
          disabled={isBusy}
        >
          Refresh
        </button>
      </div>

      <div className="workspace-tabs" role="tablist" aria-label="Analytics sections">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.key}
            className={`workspace-tab-btn${
              activeTab === tab.key ? ' workspace-tab-active' : ''
            }`}
            onClick={() => {
              setLoading(true);
              setError('');
              setDetailData(null);
              setActiveTab(tab.key);
              setFilters((prev) => ({ ...prev, page: 1 }));
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="inline-form-card analytics-filter-card">
        <div className="analytics-filters-grid">
          <div className="form-field">
            <label htmlFor="analytics-start-date">Created From</label>
            <input
              id="analytics-start-date"
              type="date"
              value={filters.start_date}
              onChange={(e) => handleFilterChange('start_date', e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="analytics-end-date">Created To</label>
            <input
              id="analytics-end-date"
              type="date"
              value={filters.end_date}
              onChange={(e) => handleFilterChange('end_date', e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="analytics-due-soon">Due Soon Window</label>
            <select
              id="analytics-due-soon"
              className="status-select"
              value={filters.due_soon_days}
              onChange={(e) =>
                handleFilterChange('due_soon_days', e.target.value)
              }
            >
              <option value="7">Next 7 days</option>
              <option value="14">Next 14 days</option>
              <option value="30">Next 30 days</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="analytics-department">Department</label>
            <select
              id="analytics-department"
              className="status-select"
              value={filters.department_id}
              onChange={(e) =>
                handleFilterChange('department_id', e.target.value)
              }
            >
              <option value="">All Accessible Departments</option>
              {filterOptions.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="analytics-team">Team</label>
            <select
              id="analytics-team"
              className="status-select"
              value={filters.team_id}
              onChange={(e) => handleFilterChange('team_id', e.target.value)}
            >
              <option value="">All Accessible Teams</option>
              {filteredTeamOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="analytics-client">Client</label>
            <select
              id="analytics-client"
              className="status-select"
              value={filters.client_id}
              onChange={(e) => handleFilterChange('client_id', e.target.value)}
            >
              <option value="">All Accessible Clients</option>
              {filterOptions.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {canViewEmployees && !isEmployee && (
            <div className="form-field">
              <label htmlFor="analytics-assignee">Assignee</label>
              <select
                id="analytics-assignee"
                className="status-select"
                value={filters.assigned_to}
                onChange={(e) =>
                  handleFilterChange('assigned_to', e.target.value)
                }
              >
                <option value="">All Assignees</option>
                <option value="unassigned">Unassigned Only</option>
                {filterOptions.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-field">
            <label htmlFor="analytics-status">Status</label>
            <select
              id="analytics-status"
              className="status-select"
              value={filters.status}
              onChange={(e) => handleFilterChange('status', e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="todo">To Do</option>
              <option value="in_progress">In Progress</option>
              <option value="done">Done</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="analytics-priority">Priority</label>
            <select
              id="analytics-priority"
              className="status-select"
              value={filters.priority}
              onChange={(e) => handleFilterChange('priority', e.target.value)}
            >
              <option value="">All Priorities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>
        <div className="analytics-filter-actions">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={handleClearFilters}
          >
            Clear Filters
          </button>
        </div>
      </div>

      {displayedError && (
        <div className="alert alert-error" role="alert">
          <span>{displayedError}</span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => {
              setLoading(true);
              setError('');
              setReloadTick((t) => t + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      {isBusy ? (
        <div className="state-box" aria-live="polite">
          Loading analytics...
        </div>
      ) : !data ? (
        <div className="state-box">No analytics data available.</div>
      ) : (
        <div className="analytics-stack">
          {activeTab === 'agency' && data.organizationCounts && (
            <div className="analytics-org-kpis">
              <div className="kpi-card">
                <span className="kpi-label">Active Clients</span>
                <strong className="kpi-value">
                  {data.organizationCounts.activeClients}
                </strong>
                <span className="kpi-meta">
                  {data.organizationCounts.archivedClients} archived excluded
                </span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Active Employees</span>
                <strong className="kpi-value">
                  {data.organizationCounts.activeEmployees}
                </strong>
                <span className="kpi-meta">
                  {data.organizationCounts.suspendedEmployees} suspended excluded
                </span>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Active Departments</span>
                <strong className="kpi-value">
                  {data.organizationCounts.activeDepartments}
                </strong>
              </div>
              <div className="kpi-card">
                <span className="kpi-label">Active Teams</span>
                <strong className="kpi-value">
                  {data.organizationCounts.activeTeams}
                </strong>
                {data.organizationCounts.inactiveTeams > 0 && (
                  <span className="kpi-meta">
                    {data.organizationCounts.inactiveTeams} inactive excluded
                  </span>
                )}
              </div>
            </div>
          )}

          {showTaskCharts && data.summary && (
            <>
              <div className="overview-kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Total Tasks</span>
                  <strong className="kpi-value">{data.summary.totalTasks}</strong>
                  <span className="kpi-meta">Distinct non-archived tasks</span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Completed</span>
                  <strong className="kpi-value">
                    {data.summary.completedTasks}
                  </strong>
                  <span className="kpi-meta">
                    {data.summary.completionRate}% completion rate
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">In Progress</span>
                  <strong className="kpi-value">
                    {data.summary.inProgressTasks}
                  </strong>
                  <span className="kpi-meta">
                    {data.summary.pendingTasks} To Do pending
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Overdue</span>
                  <strong className="kpi-value kpi-danger">
                    {data.summary.overdueTasks}
                  </strong>
                  <span className="kpi-meta">
                    {data.summary.overdueRate}% of all tasks
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">
                    Due Soon ({filters.due_soon_days}d)
                  </span>
                  <strong className="kpi-value">
                    {data.summary.dueSoonTasks}
                  </strong>
                  <span className="kpi-meta">
                    {data.summary.withoutDueDate} without due date
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Avg Completion Time</span>
                  <strong className="kpi-value">
                    {formatAvgHours(data.summary)}
                  </strong>
                  <span className="kpi-meta">
                    {data.summary.completedSampleSize} tracked
                    {data.summary.untrackedCompletedCount > 0
                      ? `, ${data.summary.untrackedCompletedCount} untracked`
                      : ''}
                  </span>
                </div>
              </div>

              <div className="analytics-two-col">
                <DistributionBarChart
                  title="Task Distribution by Status"
                  items={data.statusDistribution}
                  colorMap={STATUS_COLORS}
                />
                <DistributionBarChart
                  title="Task Distribution by Priority"
                  items={data.priorityDistribution}
                  colorMap={PRIORITY_COLORS}
                />
              </div>

              <div className="analytics-two-col">
                <AnalyticsTaskListCard
                  title="Overdue Tasks"
                  taskPage={data.overdueTasks}
                  emptyMessage="No overdue tasks match these filters."
                />
                <AnalyticsTaskListCard
                  title={`Upcoming Deadlines (Next ${filters.due_soon_days} Days)`}
                  taskPage={data.upcomingDeadlines}
                  emptyMessage="No upcoming deadlines in this window."
                />
              </div>

              {activeTab === 'performance' && data.tasks && (
                <AnalyticsTaskListCard
                  title="Filtered Task Breakdown"
                  taskPage={data.tasks}
                  emptyMessage="No tasks match the selected filters."
                  onPageChange={(nextPage) =>
                    setFilters((prev) => ({ ...prev, page: nextPage }))
                  }
                />
              )}

              {data.definitions && (
                <div className="analytics-definition-note">
                  <strong>Metric Definitions ({data.definitions.timezone}):</strong>{' '}
                  {data.definitions.deduplicationRule} Reference date:{' '}
                  {data.definitions.referenceDateUtc}. Completion averages use{' '}
                  {data.definitions.completionTimestampSource} Unassigned tasks:{' '}
                  {data.summary.withoutAssignee}.
                </div>
              )}
            </>
          )}

          {activeTab === 'departments' && (
            <div className="analytics-stack">
              {data.multiDepartmentOverlapCount > 0 && (
                <div className="analytics-definition-note">
                  <strong>Cross-Department Overlap Notice:</strong>{' '}
                  {data.multiDepartmentOverlapCount} task(s) are assigned to teams
                  across multiple departments. Intra-department multi-team tasks are
                  deduplicated per department.
                </div>
              )}
              {(!data.departments || data.departments.length === 0) ? (
                <div className="state-box">
                  No active departments available in your scope.
                </div>
              ) : (
                data.departments.map((dept) => (
                  <section key={dept.department_id} className="inline-form-card">
                    <div className="overview-panel-header">
                      <div>
                        <h3>{dept.name}</h3>
                        <p className="muted">
                          {dept.activeTeamCount} active team(s) • Completion rate:{' '}
                          {dept.completionRate}%
                        </p>
                      </div>
                      <div className="card-actions">
                        <span className="badge badge-neutral">
                          {dept.totalUniqueTasks} unique tasks
                        </span>
                        {dept.overdueTasks > 0 && (
                          <span className="badge badge-overdue">
                            {dept.overdueTasks} overdue
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="task-meta analytics-metric-strip">
                      <span>Team-Assigned: {dept.teamAssigned.total}</span>
                      <span>
                        Team Unassigned Individual:{' '}
                        {dept.teamAssigned.unassignedWorkload}
                      </span>
                      <span>Member-Assigned: {dept.memberAssignedTotal}</span>
                      <span>Completed: {dept.completedTasks}</span>
                      <span>In Progress: {dept.inProgressTasks}</span>
                    </div>
                    {dept.teams?.length > 0 && (
                      <div className="workload-list">
                        {dept.teams.map((tm) => (
                          <div key={tm.team_id} className="workload-row">
                            <strong>{tm.name}</strong>
                            <div className="task-meta">
                              <span>Total: {tm.totalTasks}</span>
                              <span>Done: {tm.completedTasks}</span>
                              <span>In Progress: {tm.inProgressTasks}</span>
                              <span>Overdue: {tm.overdueTasks}</span>
                              <span>
                                Unassigned Individual: {tm.unassignedIndividualTasks}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                ))
              )}
            </div>
          )}

          {activeTab === 'teams' && (
            <div className="analytics-stack">
              {(!data.teams || data.teams.length === 0) ? (
                <div className="state-box">
                  No active teams found in your current scope.
                </div>
              ) : (
                data.teams.map((team) => (
                  <section key={team.team_id} className="inline-form-card">
                    <div className="overview-panel-header">
                      <div>
                        <div className="client-title-row">
                          <h3>{team.name}</h3>
                          {team.department?.name && (
                            <span className="badge badge-neutral">
                              {team.department.name}
                            </span>
                          )}
                          <span className="badge badge-todo">
                            {team.activeMemberCount} active members
                          </span>
                        </div>
                        <p className="muted">
                          Managers:{' '}
                          {team.managers?.length > 0
                            ? team.managers.map((m) => m.name).join(', ')
                            : 'None assigned'}
                        </p>
                      </div>
                      <div className="card-actions">
                        <span className="badge badge-done">
                          {team.summary.completionRate}% done
                        </span>
                        {team.summary.overdueTasks > 0 && (
                          <span className="badge badge-overdue">
                            {team.summary.overdueTasks} overdue
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="task-meta analytics-metric-strip">
                      <span>Assigned Tasks: {team.summary.totalAssignedTasks}</span>
                      <span>Done: {team.summary.completedTasks}</span>
                      <span>In Progress: {team.summary.inProgressTasks}</span>
                      <span>To Do: {team.summary.pendingTasks}</span>
                      <span>
                        Due Soon ({filters.due_soon_days}d):{' '}
                        {team.summary.dueSoonTasks}
                      </span>
                      <span>
                        Unassigned Individual Responsibility:{' '}
                        {team.summary.unassignedIndividualCount}
                      </span>
                    </div>
                    {team.members?.length > 0 && (
                      <div className="workload-list">
                        {team.members.map((member) => (
                          <div key={member.user_id} className="workload-row">
                            <div className="client-title-row">
                              <span>{member.name}</span>
                              {member.job_title && (
                                <span className="badge badge-neutral">
                                  {member.job_title}
                                </span>
                              )}
                            </div>
                            <div className="task-meta">
                              <span>
                                Individual Tasks: {member.assignedTeamTasks}
                              </span>
                              <span>Done: {member.completedTeamTasks}</span>
                              <span>
                                In Progress: {member.inProgressTeamTasks}
                              </span>
                              <span>Overdue: {member.overdueTeamTasks}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                ))
              )}
            </div>
          )}

          {activeTab === 'employees' && (
            <div className="analytics-stack">
              {data.notice && (
                <div className="analytics-definition-note">{data.notice}</div>
              )}
              {(!data.employees || data.employees.length === 0) ? (
                <div className="state-box">
                  No accessible active employee records found.
                </div>
              ) : (
                <div className="workload-list">
                  {data.employees.map((emp) => (
                    <div key={emp.user_id} className="workload-row">
                      <div>
                        <div className="client-title-row">
                          <strong>{emp.name}</strong>
                          <span className="badge badge-role">{emp.role}</span>
                          {emp.job_title && (
                            <span className="badge badge-neutral">
                              {emp.job_title}
                            </span>
                          )}
                        </div>
                        <div className="task-meta">
                          <span>Assigned: {emp.assignedWorkload.total}</span>
                          <span>Done: {emp.assignedWorkload.completed}</span>
                          <span>
                            In Progress: {emp.assignedWorkload.inProgress}
                          </span>
                          <span>Overdue: {emp.assignedWorkload.overdue}</span>
                          <span>Due Soon: {emp.assignedWorkload.dueSoon}</span>
                          <span>
                            Avg Completion: {formatAvgHours(emp.assignedWorkload)}
                          </span>
                          <span>
                            Created by User: {emp.createdActivity.totalCreated}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => handleInspectEmployee(emp.user_id)}
                        disabled={detailLoading}
                      >
                        View Deadlines
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {detailData?.type === 'employee' && detailData.payload && (
                <section className="inline-form-card analytics-detail-box">
                  <div className="overview-panel-header">
                    <h3>
                      {detailData.payload.employee.name} — Deadlines
                    </h3>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => setDetailData(null)}
                    >
                      Close Detail
                    </button>
                  </div>
                  <div className="analytics-two-col">
                    <AnalyticsTaskListCard
                      title="Upcoming Deadlines"
                      taskPage={detailData.payload.upcomingDeadlines}
                      emptyMessage="No upcoming assigned deadlines."
                    />
                    <AnalyticsTaskListCard
                      title="Overdue Tasks"
                      taskPage={detailData.payload.overdueTasks}
                      emptyMessage="No overdue assigned tasks."
                    />
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === 'clients' && (
            <div className="analytics-stack">
              <div className="toolbar">
                <input
                  type="text"
                  className="search-input"
                  aria-label="Search client analytics"
                  placeholder="Filter clients by name..."
                  value={filters.search}
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                />
              </div>

              {(!data.clients || data.clients.length === 0) ? (
                <div className="state-box">
                  No accessible clients found for current filters.
                </div>
              ) : (
                <>
                  <div className="workload-list">
                    {data.clients.map((cl) => (
                      <div key={cl.client_id} className="workload-row">
                        <div>
                          <div className="client-title-row">
                            <strong>{cl.name}</strong>
                            <span className="badge badge-neutral">
                              {cl.status}
                            </span>
                            {cl.owner?.name && (
                              <span className="muted">
                                Owner: {cl.owner.name}
                              </span>
                            )}
                          </div>
                          <div className="task-meta">
                            <span>Total: {cl.totalTasks}</span>
                            <span>Done: {cl.completedTasks}</span>
                            <span>In Progress: {cl.inProgressTasks}</span>
                            <span>Pending: {cl.pendingTasks}</span>
                            <span>Overdue: {cl.overdueTasks}</span>
                            <span>Due Soon: {cl.dueSoonTasks}</span>
                            <span>Completion: {cl.completionRate}%</span>
                          </div>
                        </div>
                        <div className="card-actions">
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => handleInspectClient(cl.client_id)}
                            disabled={detailLoading}
                          >
                            Inspect Analytics
                          </button>
                          {onOpenClient && (
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() =>
                                onOpenClient({
                                  id: cl.client_id,
                                  name: cl.name,
                                  status: cl.status,
                                })
                              }
                            >
                              Open Workspace
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {data.pagination && data.pagination.totalPages > 1 && (
                    <div className="pagination">
                      <span className="muted">
                        Page {data.pagination.page} of{' '}
                        {data.pagination.totalPages} ({data.pagination.total}{' '}
                        clients)
                      </span>
                      <div className="pagination-buttons">
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={!data.pagination.hasPrev}
                          onClick={() =>
                            setFilters((prev) => ({
                              ...prev,
                              page: prev.page - 1,
                            }))
                          }
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={!data.pagination.hasNext}
                          onClick={() =>
                            setFilters((prev) => ({
                              ...prev,
                              page: prev.page + 1,
                            }))
                          }
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {detailData?.type === 'client' && detailData.payload && (
                <section className="inline-form-card analytics-detail-box">
                  <div className="overview-panel-header">
                    <div>
                      <h3>
                        {detailData.payload.clientAnalytics.name} — Client
                        Delivery Analytics
                      </h3>
                      <p className="muted">
                        Access Level:{' '}
                        {detailData.payload.clientAnalytics.effectiveAccessLevel}{' '}
                        • Avg Completion:{' '}
                        {formatAvgHours(detailData.payload.summary)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => setDetailData(null)}
                    >
                      Close Detail
                    </button>
                  </div>
                  <div className="analytics-two-col">
                    <AnalyticsTaskListCard
                      title="Client Upcoming Deadlines"
                      taskPage={detailData.payload.upcomingDeadlines}
                      emptyMessage="No upcoming deadlines for this client."
                    />
                    <AnalyticsTaskListCard
                      title="Client Overdue Tasks"
                      taskPage={detailData.payload.overdueTasks}
                      emptyMessage="No overdue tasks for this client."
                    />
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
