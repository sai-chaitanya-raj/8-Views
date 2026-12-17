import { rateLimit, MemoryStore } from 'express-rate-limit';
import { getClientIp, logSecurityEvent } from '../utils/securityLogger.js';

const stores = [];

const createLimiterStore = () => {
  const store = new MemoryStore();
  stores.push(store);
  return store;
};

const getNumericEnv = (key, fallback) => {
  const val = Number(process.env[key]);
  return Number.isFinite(val) && val > 0 ? val : fallback;
};

const isTestEnv = () => process.env.NODE_ENV === 'test';

const buildLimiter = ({
  name,
  windowEnvKey,
  defaultWindowMs,
  maxEnvKey,
  defaultMax,
  testDefaultMax = 500,
  skipSuccessfulRequests = false,
  skip,
  message = 'Too many requests, please try again later.',
}) => {
  const store = createLimiterStore();

  return rateLimit({
    windowMs: getNumericEnv(windowEnvKey, defaultWindowMs),
    limit: () =>
      getNumericEnv(maxEnvKey, isTestEnv() ? testDefaultMax : defaultMax),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    ...(typeof skip === 'function' ? { skip } : {}),
    store,
    keyGenerator: (req) => getClientIp(req) || 'unknown',
    handler: async (req, res) => {
      await logSecurityEvent({
        eventType: 'RATE_LIMIT_EXCEEDED',
        ipAddress: getClientIp(req),
        metadata: {
          limiter: name,
          method: req.method,
          path: req.originalUrl,
        },
      });
      res.status(429).json({
        success: false,
        message,
      });
    },
  });
};

const globalRateLimiter = buildLimiter({
  name: 'global',
  windowEnvKey: 'RATE_LIMIT_WINDOW_MS',
  defaultWindowMs: 15 * 60 * 1000,
  maxEnvKey: 'RATE_LIMIT_GLOBAL_MAX',
  defaultMax: 1500,
  testDefaultMax: 5000,
  skip: (req) => req.path === '/api/health' || req.path === '/api/v1/health',
});

const loginRateLimiter = buildLimiter({
  name: 'login',
  windowEnvKey: 'RATE_LIMIT_LOGIN_WINDOW_MS',
  defaultWindowMs: 15 * 60 * 1000,
  maxEnvKey: 'RATE_LIMIT_LOGIN_MAX',
  defaultMax: 15,
  testDefaultMax: 500,
  skipSuccessfulRequests: true,
  message: 'Too many login attempts. Please wait and try again.',
});

const passwordResetRateLimiter = buildLimiter({
  name: 'password_reset',
  windowEnvKey: 'RATE_LIMIT_RESET_WINDOW_MS',
  defaultWindowMs: 15 * 60 * 1000,
  maxEnvKey: 'RATE_LIMIT_RESET_MAX',
  defaultMax: 5,
  testDefaultMax: 500,
  message: 'Too many password reset requests. Please wait before trying again.',
});

const verifyResendRateLimiter = buildLimiter({
  name: 'verify_resend',
  windowEnvKey: 'RATE_LIMIT_VERIFY_WINDOW_MS',
  defaultWindowMs: 15 * 60 * 1000,
  maxEnvKey: 'RATE_LIMIT_VERIFY_RESEND_MAX',
  defaultMax: 5,
  testDefaultMax: 500,
  message: 'Too many verification email requests. Please wait before trying again.',
});

const resetAllRateLimiters = async () => {
  for (const store of stores) {
    if (typeof store.resetAll === 'function') {
      await store.resetAll();
    }
  }
};

export {
  globalRateLimiter,
  loginRateLimiter,
  passwordResetRateLimiter,
  verifyResendRateLimiter,
  resetAllRateLimiters,
};
