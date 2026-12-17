const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

const LEGACY_TOKEN_KEY = 'ctt_auth_token';
const CSRF_COOKIE_NAME = 'ctt_csrf_token';

let accessToken = null;
let unauthorizedHandler = null;
let refreshPromise = null;

export function clearLegacyStorage() {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
  }
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token || null;
  if (!token) {
    clearLegacyStorage();
  }
}

export function getCsrfTokenFromCookie() {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${CSRF_COOKIE_NAME}=`)) {
      return decodeURIComponent(trimmed.slice(CSRF_COOKIE_NAME.length + 1));
    }
  }
  return null;
}

const parseJsonSafe = async (response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const extractErrorMessage = (data, status) => {
  const firstFieldError =
    Array.isArray(data?.errors) && data.errors.length > 0
      ? data.errors[0].message
      : null;
  return (
    firstFieldError ||
    data?.message ||
    `Request failed with status ${status}`
  );
};

export async function refreshAccessToken() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const csrf = getCsrfTokenFromCookie();
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
    });

    const data = await parseJsonSafe(response);
    if (!response.ok || !data?.data?.accessToken) {
      if (response.status === 401 || response.status === 403) {
        setAccessToken(null);
      }
      const err = new Error(extractErrorMessage(data, response.status));
      err.status = response.status;
      throw err;
    }

    setAccessToken(data.data.accessToken);
    return data.data;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function apiRequest(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const csrf = isMutating ? getCsrfTokenFromCookie() : null;

  const headers = {
    'Content-Type': 'application/json',
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    ...options.headers,
  };

  let response;
  try {
    response = await fetch(url, {
      ...options,
      method,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new Error(
      'Unable to reach the server. Please check that the backend is running.'
    );
  }

  if (
    response.status === 401 &&
    !options.skipAuthRefresh &&
    !options._isRetry
  ) {
    try {
      await refreshAccessToken();
      return apiRequest(endpoint, { ...options, _isRetry: true });
    } catch (refreshErr) {
      if (refreshErr?.status === 429 || !refreshErr?.status) {
        throw refreshErr;
      }
      setAccessToken(null);
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
      throw new Error('Your session has expired. Please sign in again.');
    }
  }

  const data = await parseJsonSafe(response);

  if (response.status === 401 && !options.skipAuthReset && unauthorizedHandler) {
    setAccessToken(null);
    unauthorizedHandler();
  }

  if (!response.ok) {
    const err = new Error(extractErrorMessage(data, response.status));
    err.status = response.status;
    err.code = data?.code;
    throw err;
  }

  return data;
}
