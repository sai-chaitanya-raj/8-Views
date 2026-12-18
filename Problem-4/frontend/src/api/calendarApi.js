import { apiRequest } from './apiClient';

export function fetchCalendarEvents(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('start', filters.start);
  params.set('end', filters.end);
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.clientId) params.set('clientId', filters.clientId);
  if (filters.teamId) params.set('teamId', filters.teamId);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.status) params.set('status', filters.status);
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  return apiRequest(`/calendar/events?${params.toString()}`, { signal });
}

export function fetchUnscheduledTasks(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  if (filters.assigneeId) params.set('assigneeId', filters.assigneeId);
  if (filters.clientId) params.set('clientId', filters.clientId);
  if (filters.teamId) params.set('teamId', filters.teamId);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.status) params.set('status', filters.status);
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  params.set('page', String(filters.page || 1));
  params.set('limit', String(filters.limit || 6));
  return apiRequest(`/calendar/unscheduled?${params.toString()}`, { signal });
}
