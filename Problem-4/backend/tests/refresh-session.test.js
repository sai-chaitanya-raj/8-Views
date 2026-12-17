import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { getAccessSecret } from '../src/config/env.js';
import { hashRefreshToken } from '../src/utils/tokens.js';

const parseCookies = (setCookieHeader = []) => {
  const map = {};
  for (const raw of setCookieHeader) {
    const [pair, ...attrs] = raw.split(';').map((p) => p.trim());
    const eqIndex = pair.indexOf('=');
    const name = pair.slice(0, eqIndex);
    const value = pair.slice(eqIndex + 1);
    map[name] = { value, raw, attrs };
  }
  return map;
};

describe('Module 1: Refresh Token Rotation & Session Management', () => {
  let agencyAId;
  let agencyBId;
  let userAId;
  const password = 'StrongPassword123!';
  const emailA = 'refresh-tester-a@example.com';
  const emailB = 'refresh-tester-b@example.com';

  beforeAll(async () => {
    const resA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Refresh_Agency_A__',
      name: 'Refresh User A',
      email: emailA,
      password,
    });
    agencyAId = BigInt(resA.body.data.user.agency_id);
    userAId = BigInt(resA.body.data.user.id);

    const resB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Refresh_Agency_B__',
      name: 'Refresh User B',
      email: emailB,
      password,
    });
    agencyBId = BigInt(resB.body.data.user.agency_id);
  });

  afterAll(async () => {
    for (const agencyId of [agencyAId, agencyBId]) {
      if (agencyId) {
        await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
        await prisma.agency_memberships.deleteMany({ where: { agency_id: agencyId } });
        await prisma.users.deleteMany({ where: { agency_id: agencyId } });
        await prisma.agencies.delete({ where: { id: agencyId } });
      }
    }
    await prisma.security_events.deleteMany({
      where: { agency_id: { in: [agencyAId, agencyBId].filter(Boolean) } },
    });
    await prisma.$disconnect();
  });

  test('valid login sets HttpOnly refresh cookie, CSRF cookie, hashes DB token, and rejects invalid login', async () => {
    const bad = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password: 'WrongPassword!',
    });
    expect(bad.status).toBe(401);

    const res = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.refreshToken).toBeUndefined();

    const cookies = parseCookies(res.headers['set-cookie']);
    const refreshCookie = cookies.ctt_refresh_token;
    const csrfCookie = cookies.ctt_csrf_token;

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie.raw).toMatch(/HttpOnly/i);
    expect(refreshCookie.raw).toMatch(/Path=\/api/i);
    expect(refreshCookie.raw).toMatch(/SameSite=Lax/i);
    expect(refreshCookie.raw).toMatch(/Expires=/i);
    expect(csrfCookie).toBeDefined();
    expect(csrfCookie.raw).not.toMatch(/HttpOnly/i);
    expect(csrfCookie.raw).toMatch(/Path=\/(;|$)/i);

    const expectedHash = hashRefreshToken(refreshCookie.value);
    const dbSession = await prisma.sessions.findUnique({
      where: { token_hash: expectedHash },
    });
    expect(dbSession).not.toBeNull();
    expect(dbSession.token_hash).not.toBe(refreshCookie.value);
    expect(dbSession.user_id).toBe(userAId);
  });

  test('validates access token on /me and rejects expired access token', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const accessToken = loginRes.body.data.accessToken;

    const ok = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.email).toBe(emailA);

    const decoded = jwt.decode(accessToken);
    const expiredToken = jwt.sign(
      { ...decoded, exp: Math.floor(Date.now() / 1000) - 60 },
      getAccessSecret()
    );
    const expiredRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
  });

  test('rotates refresh token on use, rejects invalid/expired/revoked tokens, and revokes family on reuse', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const cookies1 = parseCookies(loginRes.headers['set-cookie']);
    const raw1 = cookies1.ctt_refresh_token.value;
    const csrf1 = cookies1.ctt_csrf_token.value;

    const badCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ctt_refresh_token=${raw1}`, `ctt_csrf_token=${csrf1}`]);
    expect(badCsrf.status).toBe(403);

    const badOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', [`ctt_refresh_token=${raw1}`, `ctt_csrf_token=${csrf1}`])
      .set('X-CSRF-Token', csrf1);
    expect(badOrigin.status).toBe(403);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ctt_refresh_token=${raw1}`, `ctt_csrf_token=${csrf1}`])
      .set('X-CSRF-Token', csrf1);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();

    const cookies2 = parseCookies(refreshRes.headers['set-cookie']);
    const raw2 = cookies2.ctt_refresh_token.value;
    const csrf2 = cookies2.ctt_csrf_token.value;
    expect(raw2).not.toBe(raw1);

    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ctt_refresh_token=${raw1}`, `ctt_csrf_token=${csrf1}`])
      .set('X-CSRF-Token', csrf1);
    expect(reuseRes.status).toBe(401);

    const blockedSuccessor = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ctt_refresh_token=${raw2}`, `ctt_csrf_token=${csrf2}`])
      .set('X-CSRF-Token', csrf2);
    expect(blockedSuccessor.status).toBe(401);

    const invalidRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', ['ctt_refresh_token=totally-invalid-token']);
    expect(invalidRes.status).toBe(401);

    const login2 = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const cookiesExp = parseCookies(login2.headers['set-cookie']);
    const rawExp = cookiesExp.ctt_refresh_token.value;
    const csrfExp = cookiesExp.ctt_csrf_token.value;
    await prisma.sessions.update({
      where: { token_hash: hashRefreshToken(rawExp) },
      data: { expires_at: new Date(Date.now() - 1000) },
    });
    const expRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`ctt_refresh_token=${rawExp}`, `ctt_csrf_token=${csrfExp}`])
      .set('X-CSRF-Token', csrfExp);
    expect(expRefresh.status).toBe(401);
  });

  test('handles concurrent refresh requests safely so only one succeeds', async () => {
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const cookies = parseCookies(loginRes.headers['set-cookie']);
    const raw = cookies.ctt_refresh_token.value;
    const csrf = cookies.ctt_csrf_token.value;

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`ctt_refresh_token=${raw}`, `ctt_csrf_token=${csrf}`])
        .set('X-CSRF-Token', csrf),
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`ctt_refresh_token=${raw}`, `ctt_csrf_token=${csrf}`])
        .set('X-CSRF-Token', csrf),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);
  });

  test('logout clears cookies and revokes session; logout-all revokes all concurrent devices immediately', async () => {
    const device1 = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const device2 = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const deviceB = await request(app).post('/api/v1/auth/login').send({
      email: emailB,
      password,
    });

    const c1 = parseCookies(device1.headers['set-cookie']);
    const c2 = parseCookies(device2.headers['set-cookie']);
    const cB = parseCookies(deviceB.headers['set-cookie']);

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', [
        `ctt_refresh_token=${c1.ctt_refresh_token.value}`,
        `ctt_csrf_token=${c1.ctt_csrf_token.value}`,
      ])
      .set('X-CSRF-Token', c1.ctt_csrf_token.value);
    expect(logoutRes.status).toBe(200);
    const cleared = parseCookies(logoutRes.headers['set-cookie']);
    expect(cleared.ctt_refresh_token.value).toBe('');

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `ctt_refresh_token=${c1.ctt_refresh_token.value}`,
        `ctt_csrf_token=${c1.ctt_csrf_token.value}`,
      ])
      .set('X-CSRF-Token', c1.ctt_csrf_token.value);
    expect(refreshAfterLogout.status).toBe(401);

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${device2.body.data.accessToken}`);
    expect(logoutAllRes.status).toBe(200);

    const accessAfterLogoutAll = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${device2.body.data.accessToken}`);
    expect(accessAfterLogoutAll.status).toBe(401);

    const refreshDevice2AfterAll = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `ctt_refresh_token=${c2.ctt_refresh_token.value}`,
        `ctt_csrf_token=${c2.ctt_csrf_token.value}`,
      ])
      .set('X-CSRF-Token', c2.ctt_csrf_token.value);
    expect(refreshDevice2AfterAll.status).toBe(401);

    const userBStillActive = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `ctt_refresh_token=${cB.ctt_refresh_token.value}`,
        `ctt_csrf_token=${cB.ctt_csrf_token.value}`,
      ])
      .set('X-CSRF-Token', cB.ctt_csrf_token.value);
    expect(userBStillActive.status).toBe(200);
  });

  test('rejects cross-agency forged session/user context in JWT', async () => {
    const loginA = await request(app).post('/api/v1/auth/login').send({
      email: emailA,
      password,
    });
    const decodedA = jwt.decode(loginA.body.data.accessToken);

    const forgedCrossAgency = jwt.sign(
      {
        ...decodedA,
        agencyId: agencyBId.toString(),
      },
      getAccessSecret()
    );

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${forgedCrossAgency}`);
    expect(res.status).toBe(401);
  });
});
