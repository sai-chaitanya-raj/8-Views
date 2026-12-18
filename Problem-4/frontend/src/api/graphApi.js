import { apiRequest } from './apiClient';

function buildGraphParams(filters = {}) {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (Array.isArray(filters.entity_types) && filters.entity_types.length > 0) {
    params.set('entity_types', filters.entity_types.join(','));
  }
  if (filters.department_id) {
    params.set('department_id', String(filters.department_id));
  }
  if (filters.team_id) {
    params.set('team_id', String(filters.team_id));
  }
  if (filters.job_title?.trim()) {
    params.set('job_title', filters.job_title.trim());
  }
  if (filters.role) {
    params.set('role', filters.role);
  }
  if (filters.status && filters.status !== 'ACTIVE') {
    params.set('status', filters.status);
  }
  if (filters.include_teams === false) {
    params.set('include_teams', 'false');
  }
  if (filters.max_nodes) params.set('max_nodes', String(filters.max_nodes));
  if (filters.max_edges) params.set('max_edges', String(filters.max_edges));
  if (filters.depth) params.set('depth', String(filters.depth));
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  return params.toString();
}

export function fetchGraphOverview(filters = {}, options = {}) {
  const qs = buildGraphParams(filters);
  return apiRequest(`/graph/overview${qs ? `?${qs}` : ''}`, options);
}

export function fetchOrgGraphOverview(filters = {}, options = {}) {
  const qs = buildGraphParams(filters);
  return apiRequest(`/graph/organization/overview${qs ? `?${qs}` : ''}`, options);
}

export function expandOrgDepartment(departmentId, params = {}, options = {}) {
  const qs = buildGraphParams(params);
  return apiRequest(
    `/graph/organization/departments/${encodeURIComponent(departmentId)}/expand${
      qs ? `?${qs}` : ''
    }`,
    options
  );
}

export function expandOrgTeam(teamId, params = {}, options = {}) {
  const qs = buildGraphParams(params);
  return apiRequest(
    `/graph/organization/teams/${encodeURIComponent(teamId)}/expand${
      qs ? `?${qs}` : ''
    }`,
    options
  );
}

export function expandOrgEmployee(userId, params = {}, options = {}) {
  const qs = buildGraphParams(params);
  return apiRequest(
    `/graph/organization/employees/${encodeURIComponent(userId)}/expand${
      qs ? `?${qs}` : ''
    }`,
    options
  );
}

export function fetchGraphNode(nodeId, options = {}) {
  return apiRequest(`/graph/nodes/${encodeURIComponent(nodeId)}`, options);
}

export function fetchGraphNodeNeighbors(nodeId, params = {}, options = {}) {
  const qs = buildGraphParams(params);
  return apiRequest(
    `/graph/nodes/${encodeURIComponent(nodeId)}/neighbors${qs ? `?${qs}` : ''}`,
    options
  );
}

export function fetchGraphNodeDetails(nodeId, options = {}) {
  return apiRequest(
    `/graph/nodes/${encodeURIComponent(nodeId)}/details`,
    options
  );
}
