import {
  describe,
  test,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
} from '@jest/globals';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { hashOneTimeToken } from '../src/utils/tokens.js';
import {
  getCapturedEmails,
  clearCapturedEmails,
  setSimulatedEmailFailure,
} from '../src/services/email/email.service.js';

const extractTokenFromResetEmail = (email) => {
  const match = /token=([A-Za-z0-9_-]+)/.exec(email.text);
  return match ? decodeURIComponent(match[1]) : null;
};

describe('Module 3: Secure Password Reset & Email Service', () => {
  let agencyAId;
  let agencyBId;
  let userAId;
  const emailA = 'reset-user-a@example.com';
  const emailB = 'reset-user-b@example.com';
  const initialPassword = 'InitialPassword123!';

  beforeAll(async () => {
    const resA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Reset_Agency_A__',
      name: 'Reset User A',
      email: emailA,
      password: initialPassword,
    });
    agencyAId = BigInt(resA.body.data.user.agency_id);
    userAId = BigInt(resA.body.data.user.id);

    const resB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Reset_Agency_B__',
      name: 'Reset User B',
      email: emailB,
      password: initialPassword,
    });
    agencyBId = BigInt(resB.body.data.user.agency_id);
  });

  beforeEach(() => {
    clearCapturedEmails();
  });

  afterAll(async () => {
    for (const agencyId of [agencyAId, agencyBId]) {
      if (agencyId) {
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
    }
    await prisma.security_events.deleteMany({
      where: { agency_id: { in: [agencyAId, agencyBId].filter(Boolean) } },
    });
    await prisma.$disconnect();
  });

  test('returns generic 200 for unknown email without sending email', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'does-not-exist@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/password reset link has been sent/i);
    expect(getCapturedEmails()).toHaveLength(0);
  });

  test('handles email delivery failure cleanly by invalidating token', async () => {
    setSimulatedEmailFailure('Simulated Brevo 503');
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailA });
    expect(res.status).toBe(200);

    const latest = await prisma.password_reset_tokens.findFirst({
      where: { user_id: userAId },
      orderBy: { id: 'desc' },
    });
    expect(latest.used_at).not.toBeNull();
  });

  test('stores only hashed reset token, completes valid reset, revokes existing sessions, and blocks reuse', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: initialPassword,
    });
    const oldAccessToken = loginRes.body.data.accessToken;

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailA });
    expect(forgotRes.status).toBe(200);

    const emails = getCapturedEmails();
    expect(emails).toHaveLength(1);
    expect(emails[0].template).toBe('password_reset');
    const rawToken = extractTokenFromResetEmail(emails[0]);
    expect(rawToken).toBeTruthy();

    const dbToken = await prisma.password_reset_tokens.findUnique({
      where: { token_hash: hashOneTimeToken(rawToken) },
    });
    expect(dbToken).not.toBeNull();
    expect(dbToken.token_hash).not.toBe(rawToken);
    expect(dbToken.used_at).toBeNull();

    const weakRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawToken, password: 'weak' });
    expect(weakRes.status).toBe(400);

    const newPassword = 'NewSecurePassword456!';
    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawToken, password: newPassword });
    expect(resetRes.status).toBe(200);

    const allEmails = getCapturedEmails();
    expect(allEmails.some((e) => e.template === 'password_changed')).toBe(true);

    const updatedUser = await prisma.users.findUnique({
      where: { id: userAId },
    });
    expect(await bcrypt.compare(newPassword, updatedUser.password_hash)).toBe(
      true
    );

    const oldSessionCheck = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    expect(oldSessionCheck.status).toBe(401);

    const reuseRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: rawToken, password: 'AnotherPassword789!' });
    expect(reuseRes.status).toBe(400);

    const loginOld = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: initialPassword,
    });
    expect(loginOld.status).toBe(401);

    const loginNew = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: newPassword,
    });
    expect(loginNew.status).toBe(200);

    const loginBStillWorks = await request(app).post('/api/v1/auth/login').send({
      email: emailB,
      password: initialPassword,
    });
    expect(loginBStillWorks.status).toBe(200);
  });

  test('rejects invalid and expired tokens, invalidates prior tokens on multiple requests, and handles concurrent resets safely', async () => {
    const badRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: 'non-existent-reset-token-12345', password: 'Password999!' });
    expect(badRes.status).toBe(400);

    await request(app).post('/api/v1/auth/forgot-password').send({ email: emailA });
    await request(app).post('/api/v1/auth/forgot-password').send({ email: emailA });

    const emails = getCapturedEmails();
    expect(emails).toHaveLength(2);
    const firstToken = extractTokenFromResetEmail(emails[0]);
    const secondToken = extractTokenFromResetEmail(emails[1]);

    const firstAttempt = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: firstToken, password: 'Password888!' });
    expect(firstAttempt.status).toBe(400);

    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: secondToken, password: 'ConcurrentPass123!' }),
      request(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: secondToken, password: 'ConcurrentPass456!' }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 400]);

    await request(app).post('/api/v1/auth/forgot-password').send({ email: emailA });
    const expToken = extractTokenFromResetEmail(getCapturedEmails().at(-1));
    await prisma.password_reset_tokens.update({
      where: { token_hash: hashOneTimeToken(expToken) },
      data: { expires_at: new Date(Date.now() - 5000) },
    });
    const expAttempt = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: expToken, password: 'ExpiredPass123!' });
    expect(expAttempt.status).toBe(400);
  });
});
