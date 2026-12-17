import crypto from 'node:crypto';
import {
  isProduction,
  getRefreshTokenTtlMs,
  getAllowedOrigins,
} from '../config/env.js';
import { createHttpError } from './parseId.js';
import { generateOpaqueToken } from './tokens.js';

const REFRESH_COOKIE_NAME = 'ctt_refresh_token';
const CSRF_COOKIE_NAME = 'ctt_csrf_token';

const getCookieSecurityOptions = (path = '/api') => {
  const secure =
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === 'true'
      : isProduction();
  const sameSite = process.env.COOKIE_SAME_SITE || 'lax';
  const domain = process.env.COOKIE_DOMAIN || undefined;

  return {
    secure,
    sameSite,
    path,
    ...(domain ? { domain } : {}),
  };
};

const setAuthCookies = (res, refreshToken, csrfToken = generateOpaqueToken(24)) => {
  const maxAge = getRefreshTokenTtlMs();

  res.clearCookie(CSRF_COOKIE_NAME, {
    ...getCookieSecurityOptions('/api'),
    httpOnly: false,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...getCookieSecurityOptions('/api'),
    httpOnly: true,
    maxAge,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...getCookieSecurityOptions('/'),
    httpOnly: false,
    maxAge,
  });

  return csrfToken;
};

const clearAuthCookies = (res) => {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    ...getCookieSecurityOptions('/api'),
    httpOnly: true,
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    ...getCookieSecurityOptions('/api'),
    httpOnly: false,
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    ...getCookieSecurityOptions('/'),
    httpOnly: false,
  });
};

const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const verifyCsrfForCookieEndpoint = (req) => {
  const origin = req.headers.origin;
  if (origin) {
    const allowed = getAllowedOrigins();
    if (!allowed.includes(origin)) {
      throw createHttpError(403, 'CSRF validation failed: origin not allowed');
    }
  }

  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfHeader = req.headers['x-csrf-token'];

  if (csrfCookie) {
    if (!csrfHeader || !safeEqual(csrfCookie, csrfHeader)) {
      throw createHttpError(403, 'CSRF validation failed: invalid or missing CSRF token');
    }
  }
};

export {
  REFRESH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  setAuthCookies,
  clearAuthCookies,
  verifyCsrfForCookieEndpoint,
};
