import {
  describe,
  test,
  expect,
  afterAll,
  beforeEach,
} from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { hashOneTimeToken } from '../src/utils/tokens.js';
import {
  getCapturedEmails,
  clearCapturedEmails,
  setSimulatedEmailFailure,
} from '../src/services/email/email.service.js';

const extractVerifyToken = (email) => {
  const match = /token=([A-Za-z0-9_-]+)/.exec(email.text);
  return match ? decodeURIComponent(match[1]) : null;
};

describe('Module 4: Email Verification Workflow', () => {
  const createdAgencyIds = [];
  const password = 'VerifyPassword123!';

  beforeEach(() => {
    clearCapturedEmails();
  });

  afterAll(async () => {
    for (const agencyId of createdAgencyIds) {
      await prisma.email_verification_tokens.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.password_reset_tokens.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
      await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agency_memberships.deleteMany({
        where: { agency_id: agencyId },
      });
      await prisma.users.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agencies.delete({ where: { id: agencyId } });
    }
    await prisma.security_events.deleteMany({
      where: { agency_id: { in: createdAgencyIds } },
    });
    await prisma.$disconnect();
  });

  test('sends hashed verification token on registration, blocks workspace ops until verified, and allows auth/recovery', async () => {
    const email = 'verify-flow@example.com';
    const reg = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Verify_Flow_Agency__',
      name: 'Verify User',
      email,
      password,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.email_verified).toBe(false);
    const agencyId = BigInt(reg.body.data.user.agency_id);
    createdAgencyIds.push(agencyId);
    const accessToken = reg.body.data.accessToken;

    const emails = getCapturedEmails();
    expect(emails).toHaveLength(1);
    expect(emails[0].template).toBe('email_verification');
    const rawToken = extractVerifyToken(emails[0]);
    expect(rawToken).toBeTruthy();

    const dbToken = await prisma.email_verification_tokens.findUnique({
      where: { token_hash: hashOneTimeToken(rawToken) },
    });
    expect(dbToken).not.toBeNull();
    expect(dbToken.token_hash).not.toBe(rawToken);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email_verified).toBe(false);

    const blockedClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Blocked Client' });
    expect(blockedClient.status).toBe(403);

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email });
    expect(forgotRes.status).toBe(200);

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: rawToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.user.email_verified).toBe(true);

    const reuseRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: rawToken });
    expect(reuseRes.status).toBe(400);

    const allowedClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Verified Client' });
    expect(allowedClient.status).toBe(201);
  });

  test('supports resend verification, invalidates prior tokens, handles delivery failure, expired links, and already-verified accounts', async () => {
    const email = 'verify-edge@example.com';
    const reg = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Verify_Edge_Agency__',
      name: 'Edge User',
      email,
      password,
    });
    createdAgencyIds.push(BigInt(reg.body.data.user.agency_id));
    const accessToken = reg.body.data.accessToken;

    const firstToken = extractVerifyToken(getCapturedEmails()[0]);

    setSimulatedEmailFailure('Simulated SMTP/Brevo failure');
    const failedResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({});
    expect(failedResend.status).toBe(200);
    const userStillUnverified = await prisma.users.findUnique({
      where: { id: BigInt(reg.body.data.user.id) },
    });
    expect(userStillUnverified.email_verified).toBe(false);

    setSimulatedEmailFailure(null);
    clearCapturedEmails();
    const okResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email });
    expect(okResend.status).toBe(200);
    expect(getCapturedEmails()).toHaveLength(1);
    const secondToken = extractVerifyToken(getCapturedEmails()[0]);

    const oldAttempt = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: firstToken });
    expect(oldAttempt.status).toBe(400);

    await prisma.email_verification_tokens.update({
      where: { token_hash: hashOneTimeToken(secondToken) },
      data: { expires_at: new Date(Date.now() - 5000) },
    });
    const expiredAttempt = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: secondToken });
    expect(expiredAttempt.status).toBe(400);

    clearCapturedEmails();
    await request(app)
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({});
    const thirdToken = extractVerifyToken(getCapturedEmails()[0]);

    const verifiedOk = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ token: thirdToken });
    expect(verifiedOk.status).toBe(200);

    clearCapturedEmails();
    const alreadyVerifiedResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({});
    expect(alreadyVerifiedResend.status).toBe(200);
    expect(alreadyVerifiedResend.body.message).toMatch(/already verified/i);
    expect(getCapturedEmails()).toHaveLength(0);

    const unknownResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'unknown-user@example.com' });
    expect(unknownResend.status).toBe(200);
    expect(getCapturedEmails()).toHaveLength(0);
  });
});
