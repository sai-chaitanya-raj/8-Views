import { apiRequest } from './apiClient';

export function fetchClients({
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
