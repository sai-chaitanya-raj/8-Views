import crypto from 'node:crypto';
import { createHttpError } from '../utils/parseId.js';

const isProduction = () => process.env.NODE_ENV === 'production';

const parseDurationMs = (value, fallbackMs) => {
  if (!value) return fallbackMs;
  const trimmed = String(value).trim();
  const match = /^(\d+)(ms|s|m|h|d)?$/i.exec(trimmed);
  if (!match) return fallbackMs;

  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * multipliers[unit];
};

const getAccessSecret = () => {
  const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw createHttpError(500, 'JWT_ACCESS_SECRET is not configured on the server');
  }
  if (isProduction() && secret.length < 32) {
    throw createHttpError(500, 'JWT_ACCESS_SECRET must be at least 32 characters in production');
  }
  return secret;
};

const getRefreshSecret = () => {
  const explicit = process.env.JWT_REFRESH_SECRET;
  const accessSecret = getAccessSecret();

  if (explicit) {
    if (explicit === accessSecret) {
      throw createHttpError(500, 'JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET');
    }
    if (isProduction() && explicit.length < 32) {
      throw createHttpError(500, 'JWT_REFRESH_SECRET must be at least 32 characters in production');
    }
    return explicit;
  }

  if (isProduction()) {
    throw createHttpError(500, 'JWT_REFRESH_SECRET is required in production');
  }

  return crypto
    .createHmac('sha256', accessSecret)
    .update('ctt-dev-refresh-secret-domain')
    .digest('hex');
};

const getAccessTokenExpiresIn = () =>
  process.env.JWT_ACCESS_EXPIRES_IN || '15m';

const getRefreshTokenTtlMs = () => {
  if (process.env.REFRESH_TOKEN_TTL_DAYS) {
    const days = Number(process.env.REFRESH_TOKEN_TTL_DAYS);
    if (Number.isFinite(days) && days > 0) {
      return Math.round(days * 24 * 60 * 60 * 1000);
    }
  }
  return parseDurationMs(
    process.env.JWT_REFRESH_EXPIRES_IN,
    7 * 24 * 60 * 60 * 1000
  );
};

const getPasswordResetTtlMs = () => {
  const minutes = Number(process.env.PASSWORD_RESET_TTL_MINUTES || 30);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 30) * 60 * 1000;
};

const getEmailVerifyTtlMs = () => {
  const hours = Number(process.env.EMAIL_VERIFY_TTL_HOURS || 24);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 60 * 60 * 1000;
};

const getAllowedOrigins = () => {
  if (process.env.CORS_ORIGIN) {
    return process.env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  }
  return ['http://localhost:5173', 'http://localhost:3000'];
};

const getAppBaseUrl = () =>
  (process.env.APP_BASE_URL || getAllowedOrigins()[0] || 'http://localhost:3000').replace(/\/+$/, '');

const validateEnv = () => {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL environment variable is required');
  }
  getAccessSecret();
  getRefreshSecret();
};

export {
  isProduction,
  parseDurationMs,
  getAccessSecret,
  getRefreshSecret,
  getAccessTokenExpiresIn,
  getRefreshTokenTtlMs,
  getPasswordResetTtlMs,
  getEmailVerifyTtlMs,
  getAllowedOrigins,
  getAppBaseUrl,
  validateEnv,
};
