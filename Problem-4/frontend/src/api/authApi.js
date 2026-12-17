import { apiRequest, refreshAccessToken } from './apiClient';

export function loginUser(payload) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function registerAgency(payload) {
  return apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function refreshSession() {
  return refreshAccessToken();
}

export function logoutUser() {
  return apiRequest('/auth/logout', {
    method: 'POST',
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function logoutAllSessions() {
  return apiRequest('/auth/logout-all', {
    method: 'POST',
  });
}

export function fetchCurrentUser() {
  return apiRequest('/auth/me');
}

export function requestPasswordReset(payload) {
  return apiRequest('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function resetPassword(payload) {
  return apiRequest('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function verifyEmail(token) {
  return apiRequest('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function resendVerificationEmail(payload = {}) {
  return apiRequest('/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthReset: true,
    skipAuthRefresh: true,
  });
}

export function fetchAgencyUsers() {
  return apiRequest('/auth/users');
}

export function createAgencyUser(payload) {
  return apiRequest('/auth/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateMemberRole(userId, role) {
  return apiRequest(`/auth/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function updateMemberStatus(userId, status) {
  return apiRequest(`/auth/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}
