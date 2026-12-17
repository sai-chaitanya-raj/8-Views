import { apiRequest } from './apiClient';

export function fetchKanbanBoard(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.client_id) params.set('client_id', filters.client_id);
  if (filters.status) params.set('status', filters.status);
  params.set('limit', String(filters.limit || 200));
  return apiRequest(`/kanban/board?${params.toString()}`, { signal });
}

export function fetchClientTasks(clientId) {
  return apiRequest(`/clients/${clientId}/tasks`);
}

export function createTask(clientId, payload) {
  return apiRequest(`/clients/${clientId}/tasks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTask(taskId, payload, expectedUpdatedAt = null) {
  return apiRequest(`/tasks/${taskId}`, {
    method: 'PATCH',
    headers: expectedUpdatedAt
      ? { 'X-Expected-Updated-At': expectedUpdatedAt }
      : {},
    body: JSON.stringify(payload),
  });
}

export function updateTaskStatus(taskId, status, expectedUpdatedAt = null) {
  return apiRequest(`/tasks/${taskId}/status`, {
    method: 'PATCH',
    headers: expectedUpdatedAt
      ? { 'X-Expected-Updated-At': expectedUpdatedAt }
      : {},
    body: JSON.stringify({ status }),
  });
}

export function addTaskDependency(taskId, dependsOnTaskId) {
  return apiRequest(`/tasks/${taskId}/dependencies`, {
    method: 'POST',
    body: JSON.stringify({ depends_on_task_id: dependsOnTaskId }),
  });
}

export function removeTaskDependency(taskId, dependsOnTaskId) {
  return apiRequest(`/tasks/${taskId}/dependencies/${dependsOnTaskId}`, {
    method: 'DELETE',
  });
}

export function fetchOverdueTasks() {
  return apiRequest('/tasks/overdue');
}
