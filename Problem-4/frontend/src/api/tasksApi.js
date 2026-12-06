import { apiRequest, DEFAULT_AGENCY_ID } from './apiClient';

export function fetchClientTasks(clientId) {
  return apiRequest(
    `/agencies/${DEFAULT_AGENCY_ID}/clients/${clientId}/tasks`
  );
}

export function createTask(clientId, payload) {
  return apiRequest(
    `/agencies/${DEFAULT_AGENCY_ID}/clients/${clientId}/tasks`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function updateTaskStatus(taskId, status) {
  return apiRequest(`/agencies/${DEFAULT_AGENCY_ID}/tasks/${taskId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}
