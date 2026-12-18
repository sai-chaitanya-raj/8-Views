import { apiRequest } from './apiClient';

function buildAnalyticsParams(filters = {}) {
  const params = new URLSearchParams();
  if (filters.start_date) params.set('start_date', filters.start_date);
  if (filters.end_date) params.set('end_date', filters.end_date);
  if (filters.due_soon_days) {
    params.set('due_soon_days', String(filters.due_soon_days));
  }
  if (filters.department_id) {
    params.set('department_id', String(filters.department_id));
  }
  if (filters.team_id) params.set('team_id', String(filters.team_id));
  if (filters.client_id) params.set('client_id', String(filters.client_id));
  if (filters.user_id) params.set('user_id', String(filters.user_id));
  if (filters.assigned_to) {
    params.set('assigned_to', String(filters.assigned_to));
  }
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.include_inactive) params.set('include_inactive', 'true');
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  return params.toString();
}

export function fetchAnalyticsFilters(options = {}) {
  return apiRequest('/analytics/filters', options);
}

export function fetchAgencyAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/agency${qs ? `?${qs}` : ''}`, options);
}

export function fetchTaskPerformanceAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/performance${qs ? `?${qs}` : ''}`, options);
}

export function fetchDepartmentAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/departments${qs ? `?${qs}` : ''}`, options);
}

export function fetchDepartmentAnalyticsById(
  departmentId,
  filters = {},
  options = {}
) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(
    `/analytics/departments/${departmentId}${qs ? `?${qs}` : ''}`,
    options
  );
}

export function fetchTeamAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/teams${qs ? `?${qs}` : ''}`, options);
}

export function fetchTeamAnalyticsById(teamId, filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/teams/${teamId}${qs ? `?${qs}` : ''}`, options);
}

export function fetchEmployeeAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/employees${qs ? `?${qs}` : ''}`, options);
}

export function fetchEmployeeAnalyticsById(
  userId,
  filters = {},
  options = {}
) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(
    `/analytics/employees/${userId}${qs ? `?${qs}` : ''}`,
    options
  );
}

export function fetchClientAnalytics(filters = {}, options = {}) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(`/analytics/clients${qs ? `?${qs}` : ''}`, options);
}

export function fetchClientAnalyticsById(
  clientId,
  filters = {},
  options = {}
) {
  const qs = buildAnalyticsParams(filters);
  return apiRequest(
    `/analytics/clients/${clientId}${qs ? `?${qs}` : ''}`,
    options
  );
}
