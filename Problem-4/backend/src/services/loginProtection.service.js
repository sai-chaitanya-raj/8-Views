import { createHttpError } from '../utils/parseId.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

const attemptStore = new Map();

const getThreshold = (envKey, fallback) => {
  const parsed = Number(process.env[envKey]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const getDelayConfig = () => ({
  delayThreshold: getThreshold('LOGIN_DELAY_THRESHOLD', 3),
  baseDelayMs: getThreshold(
    'LOGIN_BASE_DELAY_MS',
    process.env.NODE_ENV === 'test' ? 15 : 250
  ),
  maxDelayMs: getThreshold(
    'LOGIN_MAX_DELAY_MS',
    process.env.NODE_ENV === 'test' ? 60 : 2000
  ),
  cooldownThreshold: getThreshold('LOGIN_COOLDOWN_THRESHOLD', 8),
  cooldownMs: getThreshold('LOGIN_COOLDOWN_MS', 15 * 60 * 1000),
});

const buildKey = (email, ipAddress) =>
  `${ipAddress || 'unknown'}:${String(email || '').trim().toLowerCase()}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pruneExpired = (now) => {
  for (const [key, entry] of attemptStore.entries()) {
    if (entry.expiresAt <= now) {
      attemptStore.delete(key);
    }
  }
};

const assertLoginAllowed = async ({ email, ipAddress }) => {
  const now = Date.now();
  pruneExpired(now);

  const key = buildKey(email, ipAddress);
  const entry = attemptStore.get(key);
  if (entry && entry.cooldownUntil && entry.cooldownUntil > now) {
    await logSecurityEvent({
      eventType: 'LOGIN_COOLDOWN_BLOCKED',
      ipAddress,
      metadata: {
        retryAfterSeconds: Math.ceil((entry.cooldownUntil - now) / 1000),
      },
    });
    const err = createHttpError(
      429,
      'Too many failed login attempts. Please try again later or reset your password.'
    );
    err.retryAfterSeconds = Math.ceil((entry.cooldownUntil - now) / 1000);
    throw err;
  }
};

const recordLoginFailure = async ({ email, ipAddress }) => {
  const now = Date.now();
  const cfg = getDelayConfig();
  const key = buildKey(email, ipAddress);

  const current = attemptStore.get(key);
  const count = current && current.expiresAt > now ? current.count + 1 : 1;

  let cooldownUntil = null;
  if (count >= cfg.cooldownThreshold) {
    cooldownUntil = now + cfg.cooldownMs;
    await logSecurityEvent({
      eventType: 'LOGIN_BRUTE_FORCE_COOLDOWN',
      ipAddress,
      metadata: { failures: count },
    });
  }

  attemptStore.set(key, {
    count,
    cooldownUntil,
    expiresAt: Math.max(now + cfg.cooldownMs, cooldownUntil || 0),
  });

  if (count >= cfg.delayThreshold && count < cfg.cooldownThreshold) {
    const exponent = count - cfg.delayThreshold;
    const delayMs = Math.min(cfg.maxDelayMs, cfg.baseDelayMs * 2 ** exponent);
    await sleep(delayMs);
  }
};

const recordLoginSuccess = ({ email, ipAddress }) => {
  const key = buildKey(email, ipAddress);
  attemptStore.delete(key);
};

const clearLoginProtectionState = () => {
  attemptStore.clear();
};

export {
  assertLoginAllowed,
  recordLoginFailure,
  recordLoginSuccess,
  clearLoginProtectionState,
};
