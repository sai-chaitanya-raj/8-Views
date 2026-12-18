import { apiRequest } from './apiClient';

export function fetchClientNotes(
  clientId,
  { sort = 'newest', page = 1, limit = 10 } = {},
  { signal } = {}
) {
  const params = new URLSearchParams();
  params.set('sort', sort);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/${clientId}/notes?${params.toString()}`, {
    signal,
  });
}

export function createClientNote(clientId, payload) {
  return apiRequest(`/clients/${clientId}/notes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateClientNote(
  clientId,
  noteId,
  payload,
  expectedUpdatedAt = null
) {
  return apiRequest(`/clients/${clientId}/notes/${noteId}`, {
    method: 'PATCH',
    headers: expectedUpdatedAt
      ? { 'X-Expected-Updated-At': expectedUpdatedAt }
      : {},
    body: JSON.stringify(payload),
  });
}

export function deleteClientNote(clientId, noteId) {
  return apiRequest(`/clients/${clientId}/notes/${noteId}`, {
    method: 'DELETE',
  });
}

export function fetchClientActivity(
  clientId,
  { category = 'all', page = 1, limit = 15 } = {},
  { signal } = {}
) {
  const params = new URLSearchParams();
  params.set('category', category);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/clients/${clientId}/activity?${params.toString()}`, {
    signal,
  });
}

export function fetchClientOverview(clientId, { signal } = {}) {
  return apiRequest(`/clients/${clientId}/overview`, { signal });
}
