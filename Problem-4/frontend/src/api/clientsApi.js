import { apiRequest, DEFAULT_AGENCY_ID } from './apiClient';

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
  const query = params.toString();
  return apiRequest(`/agencies/${DEFAULT_AGENCY_ID}/clients?${query}`);
}

export function createClient(payload) {
  return apiRequest(`/agencies/${DEFAULT_AGENCY_ID}/clients`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateClient(clientId, payload) {
  return apiRequest(`/agencies/${DEFAULT_AGENCY_ID}/clients/${clientId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function archiveClient(clientId) {
  return apiRequest(
    `/agencies/${DEFAULT_AGENCY_ID}/clients/${clientId}/archive`,
    {
      method: 'PATCH',
    }
  );
}
