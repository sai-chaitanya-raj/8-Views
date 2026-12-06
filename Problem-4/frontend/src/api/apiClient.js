const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const DEFAULT_AGENCY_ID = import.meta.env.VITE_AGENCY_ID || '1';

export async function apiRequest(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      'Unable to reach the server. Please check that the backend is running.'
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const firstFieldError =
      Array.isArray(data?.errors) && data.errors.length > 0
        ? data.errors[0].message
        : null;
    const message =
      firstFieldError ||
      data?.message ||
      `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data;
}
