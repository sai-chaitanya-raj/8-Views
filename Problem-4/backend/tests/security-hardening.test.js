import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import {
  generateOpaqueToken,
  hashRefreshToken,
  hashOneTimeToken,
  signAccessToken,
  verifyAccessToken,
} from '../src/utils/tokens.js';
import { clearLoginProtectionState } from '../src/services/loginProtection.service.js';
import { resetAllRateLimiters } from '../src/middleware/rateLimit.middleware.js';
import { clearCapturedEmails } from '../src/services/email/email.service.js';

describe('Module 5 & 6: Rate Limiting, Login Protection & Security Hardening', () => {
  let agencyId;
  const email = 'hardening-user@example.com';
  const password = 'HardenedPassword123!';
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Hardening_Agency__',
      name: 'Hardening User',
      email,
      password,
    });
    agencyId = BigInt(reg.body.data.user.agency_id);
  });

  beforeEach(async () => {
    clearLoginProtectionState();
    await resetAllRateLimiters();
    clearCapturedEmails();
  });

  afterEach(() => {
    process.env.RATE_LIMIT_LOGIN_MAX = savedEnv.RATE_LIMIT_LOGIN_MAX;
    process.env.RATE_LIMIT_RESET_MAX = savedEnv.RATE_LIMIT_RESET_MAX;
    process.env.RATE_LIMIT_VERIFY_RESEND_MAX =
      savedEnv.RATE_LIMIT_VERIFY_RESEND_MAX;
    process.env.LOGIN_COOLDOWN_THRESHOLD = savedEnv.LOGIN_COOLDOWN_THRESHOLD;
    process.env.LOGIN_DELAY_THRESHOLD = savedEnv.LOGIN_DELAY_THRESHOLD;
  });

  afterAll(async () => {
    clearLoginProtectionState();
    await resetAllRateLimiters();
    if (agencyId) {
      await prisma.email_verification_tokens.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.password_reset_tokens.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agency_memberships.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.users.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agencies.delete({ where: { id: agencyId } });
    }
    await prisma.security_events.deleteMany({
      where: { agency_id: agencyId },
    });
    await prisma.$disconnect();
  });

  test('unit: generates distinct high-entropy tokens, deterministic hashes, and validates access JWT type', () => {
    const t1 = generateOpaqueToken(32);
    const t2 = generateOpaqueToken(32);
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);

    expect(hashRefreshToken(t1)).toBe(hashRefreshToken(t1));
    expect(hashRefreshToken(t1)).not.toBe(t1);
    expect(hashRefreshToken(t1)).not.toBe(hashOneTimeToken(t1));

    const jwtToken = signAccessToken({
      userId: 10n,
      agencyId: 20n,
      role: 'ADMIN',
      sessionId: 30n,
    });
    const decoded = verifyAccessToken(jwtToken);
    expect(decoded.userId).toBe('10');
    expect(decoded.agencyId).toBe('20');
    expect(decoded.sid).toBe('30');
    expect(decoded.type).toBe('access');
  });

  test('sets Helmet security headers, removes X-Powered-By, enforces CORS allowlist and body size limits', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers['x-powered-by']).toBeUndefined();
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBeDefined();

    const badCors = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://attacker.example.com');
    expect(badCors.status).toBe(403);

    const largeBody = 'a'.repeat(120 * 1024);
    const tooLarge = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: largeBody });
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.success).toBe(false);
    expect(tooLarge.body.stack).toBeUndefined();
  });

  test('applies temporary cooldown after repeated failed logins while keeping password reset accessible', async () => {
    process.env.LOGIN_DELAY_THRESHOLD = '2';
    process.env.LOGIN_COOLDOWN_THRESHOLD = '4';
    process.env.RATE_LIMIT_LOGIN_MAX = '50';

    for (let i = 0; i < 4; i += 1) {
      const failRes = await request(app).post('/api/v1/auth/login').send({
        email,
        password: 'WrongPassword!',
      });
      expect(failRes.status).toBe(401);
      expect(failRes.body.message).toBe('Invalid email or password');
    }

    const blockedRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password,
    });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers['retry-after']).toBeDefined();

    const resetStillWorks = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email });
    expect(resetStillWorks.status).toBe(200);
  });

  test('rate-limits login, forgot-password, and resend-verification endpoints', async () => {
    process.env.RATE_LIMIT_LOGIN_MAX = '3';
    process.env.RATE_LIMIT_RESET_MAX = '2';
    process.env.RATE_LIMIT_VERIFY_RESEND_MAX = '2';
    process.env.LOGIN_COOLDOWN_THRESHOLD = '20';

    for (let i = 0; i < 3; i += 1) {
      const r = await request(app).post('/api/v1/auth/login').send({
        email,
        password: 'WrongPassword!',
      });
      expect(r.status).toBe(401);
    }
    const loginLimited = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'WrongPassword!',
    });
    expect(loginLimited.status).toBe(429);

    for (let i = 0; i < 2; i += 1) {
      const r = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email });
      expect(r.status).toBe(200);
    }
    const resetLimited = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email });
    expect(resetLimited.status).toBe(429);

    for (let i = 0; i < 2; i += 1) {
      const r = await request(app)
        .post('/api/v1/auth/resend-verification')
        .send({ email });
      expect(r.status).toBe(200);
    }
    const resendLimited = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email });
    expect(resendLimited.status).toBe(429);
  });
});
