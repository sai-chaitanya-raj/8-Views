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

export function fetchHierarchyTree(params = {}) {
  return apiRequest(`/hierarchy/tree${buildQuery(params)}`);
}

export function fetchUserHierarchyProfile(userId) {
  return apiRequest(`/hierarchy/users/${userId}`);
}

export function fetchDirectReports(userId, params = {}) {
  return apiRequest(`/hierarchy/users/${userId}/reports${buildQuery(params)}`);
}

export function assignReportingManager(userId, managerUserId) {
  return apiRequest(`/hierarchy/users/${userId}/manager`, {
    method: 'POST',
    body: JSON.stringify({ manager_user_id: managerUserId }),
  });
}

export function changeReportingManager(userId, managerUserId) {
  return apiRequest(`/hierarchy/users/${userId}/manager`, {
    method: 'PATCH',
    body: JSON.stringify({ manager_user_id: managerUserId }),
  });
}

export function removeReportingManager(userId) {
  return apiRequest(`/hierarchy/users/${userId}/manager`, {
    method: 'DELETE',
  });
}

export function updateMemberJobTitle(userId, jobTitle) {
  return apiRequest(`/hierarchy/users/${userId}/job-title`, {
    method: 'PATCH',
    body: JSON.stringify({ job_title: jobTitle || null }),
  });
}

export function reassignDirectReports(fromUserId, toUserId) {
  return apiRequest('/hierarchy/reassign-reports', {
    method: 'POST',
    body: JSON.stringify({
      from_user_id: fromUserId,
      to_user_id: toUserId || null,
    }),
  });
}
