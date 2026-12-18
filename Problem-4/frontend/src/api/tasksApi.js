import { apiRequest } from './apiClient';

export function fetchKanbanBoard(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.client_id) params.set('client_id', filters.client_id);
  if (filters.team_id) params.set('team_id', filters.team_id);
  if (filters.status) params.set('status', filters.status);
  params.set('limit', String(filters.limit || 200));
  return apiRequest(`/kanban/board?${params.toString()}`, { signal });
}

export function fetchClientTasks(clientId, filters = {}) {
  const params = new URLSearchParams();
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.team_id) params.set('team_id', filters.team_id);
  const qs = params.toString();
  return apiRequest(`/clients/${clientId}/tasks${qs ? `?${qs}` : ''}`);
}

export function fetchTasks(filters = {}) {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.client_id) params.set('client_id', filters.client_id);
  if (filters.team_id) params.set('team_id', filters.team_id);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.limit) params.set('limit', String(filters.limit));
  const qs = params.toString();
  return apiRequest(`/tasks${qs ? `?${qs}` : ''}`);
}

export function fetchTaskById(taskId) {
  return apiRequest(`/tasks/${taskId}`);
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

export function fetchOverdueTasks(filters = {}) {
  const params = new URLSearchParams();
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.team_id) params.set('team_id', filters.team_id);
  const qs = params.toString();
  return apiRequest(`/tasks/overdue${qs ? `?${qs}` : ''}`);
}

export function assignTaskIndividual(taskId, assignedTo, expectedUpdatedAt = null) {
  return apiRequest(`/tasks/${taskId}/assign`, {
    method: 'PATCH',
    headers: expectedUpdatedAt
      ? { 'X-Expected-Updated-At': expectedUpdatedAt }
      : {},
    body: JSON.stringify({ assigned_to: assignedTo || null }),
  });
}

export function fetchTaskTeams(taskId) {
  return apiRequest(`/tasks/${taskId}/teams`);
}

export function assignTeamToTask(taskId, teamId) {
  return apiRequest(`/tasks/${taskId}/teams`, {
    method: 'POST',
    body: JSON.stringify({ team_id: String(teamId) }),
  });
}

export function removeTeamFromTask(taskId, teamId) {
  return apiRequest(`/tasks/${taskId}/teams/${teamId}`, {
    method: 'DELETE',
  });
}

export function fetchTeamWorkload(params = {}, options = {}) {
  const sp = new URLSearchParams();
  if (params.team_id) sp.set('team_id', String(params.team_id));
  const qs = sp.toString();
  return apiRequest(`/workload/teams${qs ? `?${qs}` : ''}`, options);
}

export function fetchIndividualWorkload(params = {}, options = {}) {
  const sp = new URLSearchParams();
  if (params.team_id) sp.set('team_id', String(params.team_id));
  if (params.user_id) sp.set('user_id', String(params.user_id));
  const qs = sp.toString();
  return apiRequest(`/workload/individuals${qs ? `?${qs}` : ''}`, options);
}
