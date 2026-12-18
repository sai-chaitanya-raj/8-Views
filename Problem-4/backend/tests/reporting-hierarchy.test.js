import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginUser = async (email) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: PASSWORD,
  });
  expect(res.status).toBe(200);
  return {
    token: res.body?.data?.accessToken,
    user: res.body?.data?.user,
  };
};

const cleanupAgencies = async (ids) => {
  if (!ids || ids.length === 0) return;
  for (const agencyId of ids) {
    await prisma.activity_logs.deleteMany({ where: { agency_id: agencyId } });
    await prisma.team_managers.deleteMany({ where: { agency_id: agencyId } });
    await prisma.team_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.teams.deleteMany({ where: { agency_id: agencyId } });
    await prisma.departments.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agency_memberships.updateMany({
      where: { agency_id: agencyId },
      data: { reports_to_membership_id: null },
    });
    await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agency_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.users.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agencies.delete({ where: { id: agencyId } });
  }
  await prisma.security_events.deleteMany({ where: { agency_id: { in: ids } } });
};

describe('Phase 4: Unlimited Management & Reporting Hierarchy', () => {
  let agencyAId;
  let agencyBId;
  let ceoA;
  let vpEngA;
  let srMgrA;
  let teamLeadA;
  let devA1;
  let devA2;
  let mktMgrA;
  let viewerA;
  let suspendedEmpA;
  let adminB;

  let deptDevId;
  let deptMktId;
  let teamBackendId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: { name: { in: ['__Hierarchy_Agency_A__', '__Hierarchy_Agency_B__'] } },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Hierarchy_Agency_A__',
      name: 'CEO Alice',
      email: 'ceo-a@hier.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Hierarchy_Agency_B__',
      name: 'CEO Bob',
      email: 'ceo-b@hier.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    ceoA = await loginUser('ceo-a@hier.test');
    adminB = await loginUser('ceo-b@hier.test');

    const createMember = async (name, email, role) => {
      const created = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${ceoA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(created.status).toBe(201);
      return created.body.data.id;
    };

    await createMember('VP Engineering', 'vp-eng@hier.test', 'MANAGER');
    await createMember('Senior Backend Manager', 'sr-mgr@hier.test', 'MANAGER');
    await createMember('Backend Team Lead', 'lead@hier.test', 'MANAGER');
    await createMember('Backend Dev 1', 'dev1@hier.test', 'EMPLOYEE');
    await createMember('Backend Dev 2', 'dev2@hier.test', 'EMPLOYEE');
    await createMember('Marketing Manager', 'mkt-mgr@hier.test', 'MANAGER');
    await createMember('Viewer A', 'viewer@hier.test', 'VIEWER');
    const suspId = await createMember(
      'Suspended Worker',
      'susp@hier.test',
      'EMPLOYEE'
    );

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    await request(app)
      .patch(`/api/v1/auth/users/${suspId}/status`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ status: 'SUSPENDED' });

    vpEngA = await loginUser('vp-eng@hier.test');
    srMgrA = await loginUser('sr-mgr@hier.test');
    teamLeadA = await loginUser('lead@hier.test');
    devA1 = await loginUser('dev1@hier.test');
    devA2 = await loginUser('dev2@hier.test');
    mktMgrA = await loginUser('mkt-mgr@hier.test');
    viewerA = await loginUser('viewer@hier.test');
    suspendedEmpA = { id: suspId };

    const dDev = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ name: 'Development' });
    deptDevId = dDev.body.data.id;

    const dMkt = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ name: 'Marketing' });
    deptMktId = dMkt.body.data.id;

    const tBack = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ department_id: deptDevId, name: 'Backend Team' });
    teamBackendId = tBack.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ user_id: devA1.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamBackendId}/managers`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ user_id: srMgrA.user.id });
  }, 30000);

  afterAll(async () => {
    const ids = [agencyAId, agencyBId].filter(Boolean);
    await cleanupAgencies(ids);
    await prisma.$disconnect();
  }, 30000);

  test('builds unlimited-depth hierarchy across 5 levels, updates job titles without granting privileges, and supports team/dept independence', async () => {
    await request(app)
      .patch(`/api/v1/hierarchy/users/${ceoA.user.id}/job-title`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ job_title: 'CEO' });

    const r1 = await request(app)
      .post(`/api/v1/hierarchy/users/${vpEngA.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: ceoA.user.id });
    expect(r1.status).toBe(201);

    const dupAssign = await request(app)
      .post(`/api/v1/hierarchy/users/${vpEngA.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: ceoA.user.id });
    expect(dupAssign.status).toBe(409);

    expect(
      (
        await request(app)
          .post(`/api/v1/hierarchy/users/${srMgrA.user.id}/manager`)
          .set('Authorization', `Bearer ${ceoA.token}`)
          .send({ manager_user_id: vpEngA.user.id })
      ).status
    ).toBe(201);

    expect(
      (
        await request(app)
          .post(`/api/v1/hierarchy/users/${teamLeadA.user.id}/manager`)
          .set('Authorization', `Bearer ${ceoA.token}`)
          .send({ manager_user_id: srMgrA.user.id })
      ).status
    ).toBe(201);

    expect(
      (
        await request(app)
          .post(`/api/v1/hierarchy/users/${devA1.user.id}/manager`)
          .set('Authorization', `Bearer ${ceoA.token}`)
          .send({ manager_user_id: teamLeadA.user.id })
      ).status
    ).toBe(201);

    expect(
      (
        await request(app)
          .post(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
          .set('Authorization', `Bearer ${ceoA.token}`)
          .send({ manager_user_id: teamLeadA.user.id })
      ).status
    ).toBe(201);

    expect(
      (
        await request(app)
          .post(`/api/v1/hierarchy/users/${mktMgrA.user.id}/manager`)
          .set('Authorization', `Bearer ${ceoA.token}`)
          .send({ manager_user_id: ceoA.user.id })
      ).status
    ).toBe(201);

    const setTitleEmp = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA1.user.id}/job-title`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ job_title: 'Director of Vibes' });
    expect(setTitleEmp.status).toBe(200);
    expect(setTitleEmp.body.data.job_title).toBe('Director of Vibes');

    const titleDoesNotGrantClientCreate = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${devA1.token}`)
      .send({ name: 'Should Be Denied' });
    expect(titleDoesNotGrantClientCreate.status).toBe(403);

    const chainRes = await request(app)
      .get(`/api/v1/hierarchy/users/${devA1.user.id}/chain`)
      .set('Authorization', `Bearer ${devA1.token}`);
    expect(chainRes.status).toBe(200);
    expect(chainRes.body.data.map((n) => n.user_id)).toEqual([
      ceoA.user.id,
      vpEngA.user.id,
      srMgrA.user.id,
      teamLeadA.user.id,
      devA1.user.id,
    ]);

    const descendantsRes = await request(app)
      .get(`/api/v1/hierarchy/users/${ceoA.user.id}/descendants`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(descendantsRes.status).toBe(200);
    expect(descendantsRes.body.data.length).toBeGreaterThanOrEqual(6);

    const leadReports = await request(app)
      .get(`/api/v1/hierarchy/users/${teamLeadA.user.id}/reports?page=1&limit=1`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(leadReports.status).toBe(200);
    expect(leadReports.body.data).toHaveLength(1);
    expect(leadReports.body.pagination.total).toBe(2);
    expect(leadReports.body.pagination.hasNext).toBe(true);

    const teamHier = await request(app)
      .get(`/api/v1/hierarchy/teams/${teamBackendId}`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(teamHier.status).toBe(200);
    expect(teamHier.body.data.nodes.map((n) => n.user_id)).toEqual(
      expect.arrayContaining([devA1.user.id, srMgrA.user.id])
    );

    const crossDeptAssign = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: mktMgrA.user.id });
    expect(crossDeptAssign.status).toBe(200);

    await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: teamLeadA.user.id });

    const devHier = await request(app)
      .get(`/api/v1/hierarchy/departments/${deptDevId}`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(devHier.status).toBe(200);
  });

  test('rejects self-reporting, circular reporting loops, suspended/ineligible users, and cross-agency links at API and DB levels', async () => {
    const selfReport = await request(app)
      .patch(`/api/v1/hierarchy/users/${vpEngA.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: vpEngA.user.id });
    expect(selfReport.status).toBe(400);

    const cycleRes = await request(app)
      .patch(`/api/v1/hierarchy/users/${ceoA.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: teamLeadA.user.id });
    expect(cycleRes.status).toBe(400);

    const ceoManagerAfterFail = await request(app)
      .get(`/api/v1/hierarchy/users/${ceoA.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(ceoManagerAfterFail.body.data).toBeNull();

    const suspendedMgr = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: suspendedEmpA.id });
    expect(suspendedMgr.status).toBe(400);

    const suspendedSubject = await request(app)
      .patch(`/api/v1/hierarchy/users/${suspendedEmpA.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: teamLeadA.user.id });
    expect(suspendedSubject.status).toBe(400);

    const employeeAsManager = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: devA1.user.id });
    expect(employeeAsManager.status).toBe(400);

    const viewerAsManager = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: viewerA.user.id });
    expect(viewerAsManager.status).toBe(400);

    const crossAgencyMgr = await request(app)
      .patch(`/api/v1/hierarchy/users/${devA2.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ manager_user_id: adminB.user.id });
    expect(crossAgencyMgr.status).toBe(404);

    const crossAgencyProfile = await request(app)
      .get(`/api/v1/hierarchy/users/${adminB.user.id}`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(crossAgencyProfile.status).toBe(404);

    const mVp = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: BigInt(vpEngA.user.id),
          agency_id: agencyAId,
        },
      },
    });
    const mBob = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: BigInt(adminB.user.id),
          agency_id: agencyBId,
        },
      },
    });

    await expect(
      prisma.agency_memberships.update({
        where: { id: mVp.id },
        data: { reports_to_membership_id: mVp.id },
      })
    ).rejects.toThrow();

    await expect(
      prisma.agency_memberships.update({
        where: { id: mVp.id },
        data: { reports_to_membership_id: mBob.id },
      })
    ).rejects.toThrow();
  });

  test('enforces permissions, blocks suspending managers with active reports, and records hierarchy activity logs', async () => {
    expect(
      (
        await request(app)
          .patch(`/api/v1/hierarchy/users/${devA1.user.id}/manager`)
          .set('Authorization', `Bearer ${vpEngA.token}`)
          .send({ manager_user_id: vpEngA.user.id })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/hierarchy/users/${devA1.user.id}/manager`)
          .set('Authorization', `Bearer ${devA1.token}`)
          .send({ manager_user_id: ceoA.user.id })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .delete(`/api/v1/hierarchy/users/${devA1.user.id}/manager`)
          .set('Authorization', `Bearer ${viewerA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/hierarchy/users/${devA2.user.id}/reports`)
          .set('Authorization', `Bearer ${devA1.token}`)
      ).status
    ).toBe(403);

    const suspendWithReports = await request(app)
      .patch(`/api/v1/auth/users/${teamLeadA.user.id}/status`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendWithReports.status).toBe(400);

    const demoteWithReports = await request(app)
      .patch(`/api/v1/auth/users/${teamLeadA.user.id}/role`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ role: 'EMPLOYEE' });
    expect(demoteWithReports.status).toBe(400);

    const badSubtreeReassign = await request(app)
      .post('/api/v1/hierarchy/reassign-reports')
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({
        from_user_id: vpEngA.user.id,
        to_user_id: teamLeadA.user.id,
      });
    expect(badSubtreeReassign.status).toBe(400);

    const goodReassign = await request(app)
      .post('/api/v1/hierarchy/reassign-reports')
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({
        from_user_id: teamLeadA.user.id,
        to_user_id: srMgrA.user.id,
      });
    expect(goodReassign.status).toBe(200);
    expect(goodReassign.body.data.reassignedCount).toBe(2);

    const suspendAfterReassign = await request(app)
      .patch(`/api/v1/auth/users/${teamLeadA.user.id}/status`)
      .set('Authorization', `Bearer ${ceoA.token}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendAfterReassign.status).toBe(200);

    const removedRel = await request(app)
      .delete(`/api/v1/hierarchy/users/${devA1.user.id}/manager`)
      .set('Authorization', `Bearer ${ceoA.token}`);
    expect(removedRel.status).toBe(200);
    expect(removedRel.body.data.reports_to_user_id).toBeNull();

    const logs = await prisma.activity_logs.findMany({
      where: {
        agency_id: agencyAId,
        category: 'hierarchy',
      },
      orderBy: { id: 'asc' },
    });
    const actions = logs.map((l) => l.action);
    expect(actions).toContain('JOB_TITLE_UPDATED');
    expect(actions).toContain('REPORTING_MANAGER_ASSIGNED');
    expect(actions).toContain('REPORTING_MANAGER_CHANGED');
    expect(actions).toContain('REPORTING_SUBTREE_REASSIGNED');
    expect(actions).toContain('REPORTING_MANAGER_REMOVED');
  });
});
