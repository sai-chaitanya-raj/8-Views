import { apiRequest } from './apiClient';

export function loginUser(payload) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
  });
}

export function registerAgency(payload) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
  });
}

export function fetchCurrentUser() {
  return apiRequest('/auth/me');
}
