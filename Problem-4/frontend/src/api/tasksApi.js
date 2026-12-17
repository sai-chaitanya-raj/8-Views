import { apiRequest } from './apiClient';

export function fetchClientTasks(clientId) {
  return apiRequest(`/clients/${clientId}/tasks`);
}

export function createTask(clientId, payload) {
  return apiRequest(`/clients/${clientId}/tasks`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTask(taskId, payload) {
  return apiRequest(`/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateTaskStatus(taskId, status) {
  return apiRequest(`/tasks/${taskId}/status`, {
    method: 'PATCH',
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
