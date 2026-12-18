import { apiRequest } from './apiClient';

export function fetchClients({
  search = '',
  status = '',
  owner_user_id: ownerUserId = '',
  unassigned = false,
  page = 1,
  limit = 10,
} = {}) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  if (unassigned) {
    params.set('unassigned', 'true');
  } else if (ownerUserId) {
    params.set('owner_user_id', String(ownerUserId));
  }
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients?${params.toString()}`);
}

export function fetchArchivedClients({
  search = '',
  status = '',
  page = 1,
  limit = 10,
} = {}) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/archived?${params.toString()}`);
}

export function fetchClientById(clientId) {
  return apiRequest(`/clients/${clientId}`);
}

export function createClient(payload) {
  return apiRequest('/clients', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateClient(clientId, payload) {
  return apiRequest(`/clients/${clientId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function archiveClient(clientId) {
  return apiRequest(`/clients/${clientId}/archive`, {
    method: 'PATCH',
  });
}

export function restoreClient(clientId) {
  return apiRequest(`/clients/${clientId}/restore`, {
    method: 'PATCH',
  });
}

export function fetchOwnedClients({
  userId = '',
  unassigned = false,
  search = '',
  status = '',
  page = 1,
  limit = 10,
} = {}) {
  const params = new URLSearchParams();
  if (userId) params.set('user_id', String(userId));
  if (unassigned) params.set('unassigned', 'true');
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/owned?${params.toString()}`);
}

export function fetchAccessibleClients({
  userId = '',
  search = '',
  status = '',
  page = 1,
  limit = 10,
} = {}) {
  const params = new URLSearchParams();
  if (userId) params.set('user_id', String(userId));
  if (search.trim()) params.set('search', search.trim());
  if (status) params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/accessible?${params.toString()}`);
}

export function fetchClientOwner(clientId, options = {}) {
  return apiRequest(`/clients/${clientId}/owner`, options);
}

export function setClientOwner(clientId, ownerUserId) {
  return apiRequest(`/clients/${clientId}/owner`, {
    method: 'PUT',
    body: JSON.stringify({
      owner_user_id: ownerUserId || null,
    }),
  });
}

export function removeClientOwner(clientId) {
  return apiRequest(`/clients/${clientId}/owner`, {
    method: 'DELETE',
  });
}

export function fetchMyClientAccess(clientId, options = {}) {
  return apiRequest(`/clients/${clientId}/my-access`, options);
}

export function fetchClientAccessUsers(
  clientId,
  { status = 'ACTIVE', page = 1, limit = 20 } = {},
  options = {}
) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/${clientId}/access?${params.toString()}`, options);
}

export function grantClientAccess(clientId, payload) {
  return apiRequest(`/clients/${clientId}/access`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateClientAccessLevel(clientId, userId, accessLevel) {
  return apiRequest(`/clients/${clientId}/access/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ access_level: accessLevel }),
  });
}

export function revokeClientAccess(clientId, userId) {
  return apiRequest(`/clients/${clientId}/access/${userId}`, {
    method: 'DELETE',
  });
}

export function fetchClientTeams(clientId, options = {}) {
  return apiRequest(`/clients/${clientId}/teams`, options);
}

export function assignTeamToClient(clientId, teamId) {
  return apiRequest(`/clients/${clientId}/teams`, {
    method: 'POST',
    body: JSON.stringify({ team_id: String(teamId) }),
  });
}

export function removeTeamFromClient(clientId, teamId) {
  return apiRequest(`/clients/${clientId}/teams/${teamId}`, {
    method: 'DELETE',
  });
}
