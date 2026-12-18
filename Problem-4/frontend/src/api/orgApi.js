import { apiRequest } from './apiClient';

const buildQuery = (params = {}) => {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      sp.set(key, String(val));
    }
  });
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
};

export function fetchDepartments(params = {}) {
  return apiRequest(`/departments${buildQuery(params)}`);
}

export function fetchDepartmentById(departmentId) {
  return apiRequest(`/departments/${departmentId}`);
}

export function createDepartment(payload) {
  return apiRequest('/departments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDepartment(departmentId, payload) {
  return apiRequest(`/departments/${departmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function activateDepartment(departmentId) {
  return apiRequest(`/departments/${departmentId}/activate`, {
    method: 'PATCH',
  });
}

export function deactivateDepartment(departmentId) {
  return apiRequest(`/departments/${departmentId}/deactivate`, {
    method: 'PATCH',
  });
}

export function fetchTeams(params = {}) {
  return apiRequest(`/teams${buildQuery(params)}`);
}

export function fetchTeamById(teamId) {
  return apiRequest(`/teams/${teamId}`);
}

export function createTeam(payload) {
  return apiRequest('/teams', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTeam(teamId, payload) {
  return apiRequest(`/teams/${teamId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function activateTeam(teamId) {
  return apiRequest(`/teams/${teamId}/activate`, {
    method: 'PATCH',
  });
}

export function deactivateTeam(teamId) {
  return apiRequest(`/teams/${teamId}/deactivate`, {
    method: 'PATCH',
  });
}

export function fetchTeamMembers(teamId, params = {}) {
  return apiRequest(`/teams/${teamId}/members${buildQuery(params)}`);
}

export function addTeamMember(teamId, payload) {
  return apiRequest(`/teams/${teamId}/members`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTeamMemberStatus(teamId, userId, status) {
  return apiRequest(`/teams/${teamId}/members/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function removeTeamMember(teamId, userId) {
  return apiRequest(`/teams/${teamId}/members/${userId}`, {
    method: 'DELETE',
  });
}

export function fetchUserTeams(userId) {
  return apiRequest(`/users/${userId}/teams`);
}

export function assignTeamManager(teamId, userId) {
  return apiRequest(`/teams/${teamId}/managers`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });
}

export function removeTeamManager(teamId, userId) {
  return apiRequest(`/teams/${teamId}/managers/${userId}`, {
    method: 'DELETE',
  });
}

export function fetchTeamClients(teamId, params = {}) {
  return apiRequest(`/teams/${teamId}/clients${buildQuery(params)}`);
}
