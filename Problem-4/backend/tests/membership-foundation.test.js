import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginWithRefresh = async (email, password = PASSWORD) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password,
  });
  return {
    res,
    accessToken: res.body?.data?.accessToken,
    user: res.body?.data?.user,
    cookies: res.headers['set-cookie'],
  };
};

const extractCookieValue = (cookies, name) => {
  if (!Array.isArray(cookies)) return null;
  for (const raw of cookies) {
    const part = raw.split(';')[0];
    if (part.startsWith(`${name}=`)) {
      return part.slice(name.length + 1);
    }
  }
  return null;
};

describe('Phase 2: Agency Membership & Organizational Foundation', () => {
  let agencyAId;
  let agencyBId;
  let adminA1;
  let adminA2;
  let employeeA;
  let adminB;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase2_Agency_A__',
      name: 'Admin A1',
      email: 'p2-admin-a1@agency.test',
      password: PASSWORD,
      agency_id: '999999',
      role: 'VIEWER',
    });
    expect(regA.status).toBe(201);
    expect(regA.body.data.user.role).toBe('ADMIN');
    expect(regA.body.data.user.membership_status).toBe('ACTIVE');
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase2_Agency_B__',
      name: 'Admin B',
      email: 'p2-admin-b@agency.test',
      password: PASSWORD,
    });
    expect(regB.status).toBe(201);
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA1 = await loginWithRefresh('p2-admin-a1@agency.test');
    adminB = await loginWithRefresh('p2-admin-b@agency.test');

    const createAdmin2 = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({
        name: 'Admin A2',
        email: 'p2-admin-a2@agency.test',
        password: PASSWORD,
        role: 'ADMIN',
        agency_id: agencyBId.toString(),
      });
    expect(createAdmin2.status).toBe(201);
    expect(createAdmin2.body.data.agency_id).toBe(agencyAId.toString());

    const createEmp = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({
        name: 'Employee A',
        email: 'p2-emp-a@agency.test',
        password: PASSWORD,
        role: 'EMPLOYEE',
      });
    expect(createEmp.status).toBe(201);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA2 = await loginWithRefresh('p2-admin-a2@agency.test');
    employeeA = await loginWithRefresh('p2-emp-a@agency.test');
  });

  afterAll(async () => {
    const ids = [agencyAId, agencyBId].filter(Boolean);
    for (const id of ids) {
      await prisma.clients.deleteMany({ where: { agency_id: id } });
      await prisma.sessions.deleteMany({ where: { agency_id: id } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: id } });
      await prisma.users.deleteMany({ where: { agency_id: id } });
      await prisma.agencies.delete({ where: { id } });
    }
    await prisma.security_events.deleteMany({ where: { agency_id: { in: ids } } });
    await prisma.$disconnect();
  });

  test('enforces single-agency one-membership-per-user and composite FK constraints at database level', async () => {
    const empId = BigInt(employeeA.user.id);

    const membership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: empId,
          agency_id: agencyAId,
        },
      },
    });
    expect(membership).not.toBeNull();
    expect(membership.role).toBe('EMPLOYEE');
    expect(membership.status).toBe('ACTIVE');

    await expect(
      prisma.agency_memberships.create({
        data: {
          user_id: empId,
          agency_id: agencyAId,
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      })
    ).rejects.toThrow();

    await expect(
      prisma.agency_memberships.create({
        data: {
          user_id: empId,
          agency_id: agencyBId,
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      })
    ).rejects.toThrow();
  });

  test('rejects invalid roles, self-role updates (even with 2 active admins), and agency_id/extra field tampering', async () => {
    const invalidInvite = await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({
        name: 'Bad Role User',
        email: 'bad-role@agency.test',
        password: PASSWORD,
        role: 'SUPER_ADMIN',
      });
    expect(invalidInvite.status).toBe(400);

    const invalidRolePatch = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/role`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ role: 'OWNER' });
    expect(invalidRolePatch.status).toBe(400);

    const selfDemote = await request(app)
      .patch(`/api/v1/auth/users/${adminA1.user.id}/role`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ role: 'MANAGER' });
    expect(selfDemote.status).toBe(403);

    const selfPromoteAttempt = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/role`)
      .set('Authorization', `Bearer ${employeeA.accessToken}`)
      .send({ role: 'ADMIN' });
    expect(selfPromoteAttempt.status).toBe(403);

    const roleTamperAgency = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/role`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ role: 'MANAGER', agency_id: agencyBId.toString() });
    expect(roleTamperAgency.status).toBe(400);

    const statusTamperRole = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/status`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ status: 'SUSPENDED', role: 'ADMIN' });
    expect(statusTamperRole.status).toBe(400);

    const crossAgencyStatus = await request(app)
      .patch(`/api/v1/auth/users/${adminB.user.id}/status`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(crossAgencyStatus.status).toBe(404);
  });

  test('propagates authoritative role changes immediately on existing access tokens and refreshed sessions', async () => {
    const blockedBefore = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.accessToken}`)
      .send({ name: 'Emp Denied Before Promotion' });
    expect(blockedBefore.status).toBe(403);

    const promote = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/role`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ role: 'MANAGER' });
    expect(promote.status).toBe(200);
    expect(promote.body.data.role).toBe('MANAGER');

    const meAfterPromote = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${employeeA.accessToken}`);
    expect(meAfterPromote.status).toBe(200);
    expect(meAfterPromote.body.data.role).toBe('MANAGER');

    const allowedWithSameToken = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.accessToken}`)
      .send({ name: 'Manager Client After Promotion' });
    expect(allowedWithSameToken.status).toBe(201);

    const csrfToken = extractCookieValue(employeeA.cookies, 'ctt_csrf_token');
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', employeeA.cookies)
      .set('X-CSRF-Token', csrfToken);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.user.role).toBe('MANAGER');
    employeeA = {
      ...employeeA,
      accessToken: refreshRes.body.data.accessToken,
      cookies: refreshRes.headers['set-cookie'],
    };

    const demote = await request(app)
      .patch(`/api/v1/auth/users/${employeeA.user.id}/role`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ role: 'EMPLOYEE' });
    expect(demote.status).toBe(200);

    const blockedAfterDemote = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.accessToken}`)
      .send({ name: 'Should Fail After Demotion' });
    expect(blockedAfterDemote.status).toBe(403);
  });

  test('suspending membership revokes active sessions and blocks API/refresh/login until reactivated', async () => {
    const freshEmp = await loginWithRefresh('p2-emp-a@agency.test');
    const empId = BigInt(freshEmp.user.id);

    const suspendRes = await request(app)
      .patch(`/api/v1/auth/users/${empId.toString()}/status`)
      .set('Authorization', `Bearer ${adminA2.accessToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.membership_status).toBe('SUSPENDED');

    const activeSessionsAfterSuspend = await prisma.sessions.count({
      where: {
        user_id: empId,
        agency_id: agencyAId,
        revoked_at: null,
      },
    });
    expect(activeSessionsAfterSuspend).toBe(0);

    const meWhileSuspended = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshEmp.accessToken}`);
    expect(meWhileSuspended.status).toBe(401);

    const csrfToken = extractCookieValue(freshEmp.cookies, 'ctt_csrf_token');
    const refreshWhileSuspended = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', freshEmp.cookies)
      .set('X-CSRF-Token', csrfToken);
    expect(refreshWhileSuspended.status).toBe(401);

    const loginWhileSuspended = await loginWithRefresh('p2-emp-a@agency.test');
    expect(loginWhileSuspended.res.status).toBe(403);

    const reactivateRes = await request(app)
      .patch(`/api/v1/auth/users/${empId.toString()}/status`)
      .set('Authorization', `Bearer ${adminA1.accessToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.data.membership_status).toBe('ACTIVE');

    const loginAfterReactivate = await loginWithRefresh('p2-emp-a@agency.test');
    expect(loginAfterReactivate.res.status).toBe(200);
  });
});
