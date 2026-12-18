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
    await prisma.client_notes.deleteMany({ where: { agency_id: agencyId } });
    await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
    await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
    await prisma.client_team_memberships.deleteMany({
      where: { agency_id: agencyId },
    });
    await prisma.client_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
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

describe('Phase 5: Client Ownership, User Access, Team Access & Authorization', () => {
  let agencyAId;
  let agencyBId;

  let adminA;
  let managerA;
  let empOwnerA;
  let empEditA;
  let empManageA;
  let empTeamMemberA;
  let empOutsideA;
  let viewerA;
  let suspendedEmpA;
  let adminB;

  let deptId;
  let teamMarketingId;
  let teamInactiveId;
  let teamBId;

  let clientAlphaId;
  let clientBetaId;
  let clientGammaId;
  let clientArchivedId;
  let clientBId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: {
        name: { in: ['__Phase5_Agency_A__', '__Phase5_Agency_B__'] },
      },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase5_Agency_A__',
      name: 'Admin Alice',
      email: 'p5-admin-a@access.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase5_Agency_B__',
      name: 'Admin Bob',
      email: 'p5-admin-b@access.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginUser('p5-admin-a@access.test');
    adminB = await loginUser('p5-admin-b@access.test');

    const createMember = async (name, email, role) => {
      const created = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(created.status).toBe(201);
      return created.body.data.id;
    };

    await createMember('Manager Maya', 'p5-mgr-a@access.test', 'MANAGER');
    await createMember('Owner Employee', 'p5-owner@access.test', 'EMPLOYEE');
    await createMember('Edit Employee', 'p5-edit@access.test', 'EMPLOYEE');
    await createMember('Manage Employee', 'p5-manage@access.test', 'EMPLOYEE');
    await createMember('Team Member', 'p5-teammem@access.test', 'EMPLOYEE');
    await createMember('Outside Employee', 'p5-outside@access.test', 'EMPLOYEE');
    await createMember('Viewer Vera', 'p5-viewer@access.test', 'VIEWER');
    const suspId = await createMember(
      'Suspended Sam',
      'p5-susp@access.test',
      'EMPLOYEE'
    );

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    await request(app)
      .patch(`/api/v1/auth/users/${suspId}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    managerA = await loginUser('p5-mgr-a@access.test');
    empOwnerA = await loginUser('p5-owner@access.test');
    empEditA = await loginUser('p5-edit@access.test');
    empManageA = await loginUser('p5-manage@access.test');
    empTeamMemberA = await loginUser('p5-teammem@access.test');
    empOutsideA = await loginUser('p5-outside@access.test');
    viewerA = await loginUser('p5-viewer@access.test');
    suspendedEmpA = { id: suspId };

    await request(app)
      .patch(`/api/v1/hierarchy/users/${empOwnerA.user.id}/job-title`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ job_title: 'Account Lead' });

    const dRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Success' });
    deptId = dRes.body.data.id;

    const tMkt = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptId, name: 'Marketing Team' });
    teamMarketingId = tMkt.body.data.id;

    const tInact = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptId, name: 'Paused Team' });
    teamInactiveId = tInact.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamMarketingId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empTeamMemberA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamMarketingId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empOwnerA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamMarketingId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: managerA.user.id });

    await request(app)
      .patch(`/api/v1/teams/${teamInactiveId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const dB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Dept' });
    const tB = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ department_id: dB.body.data.id, name: 'Agency B Team' });
    teamBId = tB.body.data.id;

    const c1 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Alpha' });
    clientAlphaId = c1.body.data.id;

    const c2 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Beta' });
    clientBetaId = c2.body.data.id;

    const c3 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Gamma' });
    clientGammaId = c3.body.data.id;

    const cArch = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Archived Client Delta' });
    clientArchivedId = cArch.body.data.id;
    await request(app)
      .patch(`/api/v1/clients/${clientArchivedId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Confidential Client B' });
    clientBId = cB.body.data.id;
  }, 30000);

  afterAll(async () => {
    await cleanupAgencies([agencyAId, agencyBId].filter(Boolean));
    await prisma.$disconnect();
  }, 30000);

  test('manages primary client ownership with job title/department metadata, lifecycle validation, and activity logs', async () => {
    const assignOwner = await request(app)
      .put(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ owner_user_id: empOwnerA.user.id });
    expect(assignOwner.status).toBe(200);
    expect(assignOwner.body.data.owner_user_id).toBe(empOwnerA.user.id);
    expect(assignOwner.body.data.owner.job_title).toBe('Account Lead');
    expect(assignOwner.body.data.owner.department.name).toBe('Client Success');

    const getOwner = await request(app)
      .get(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${empOwnerA.token}`);
    expect(getOwner.status).toBe(200);
    expect(getOwner.body.data.owner.name).toBe('Owner Employee');

    const ownedByOwner = await request(app)
      .get('/api/v1/clients/owned')
      .set('Authorization', `Bearer ${empOwnerA.token}`);
    expect(ownedByOwner.status).toBe(200);
    expect(ownedByOwner.body.data.map((c) => c.id)).toEqual([clientAlphaId]);

    const unassignedList = await request(app)
      .get('/api/v1/clients/owned?unassigned=true')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(unassignedList.status).toBe(200);
    expect(unassignedList.body.data.map((c) => c.id)).toEqual(
      expect.arrayContaining([clientBetaId, clientGammaId])
    );
    expect(unassignedList.body.data.some((c) => c.id === clientAlphaId)).toBe(
      false
    );

    const suspOwner = await request(app)
      .put(`/api/v1/clients/${clientBetaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ owner_user_id: suspendedEmpA.id });
    expect(suspOwner.status).toBe(400);

    const viewerOwner = await request(app)
      .put(`/api/v1/clients/${clientBetaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ owner_user_id: viewerA.user.id });
    expect(viewerOwner.status).toBe(400);

    const crossOwner = await request(app)
      .put(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ owner_user_id: adminB.user.id });
    expect(crossOwner.status).toBe(404);

    const unauthOwnerChange = await request(app)
      .put(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${empOutsideA.token}`)
      .send({ owner_user_id: empOutsideA.user.id });
    expect(unauthOwnerChange.status).toBe(403);

    const empOwnerEdit = await request(app)
      .patch(`/api/v1/clients/${clientAlphaId}`)
      .set('Authorization', `Bearer ${empOwnerA.token}`)
      .send({ phone: '+15551234567' });
    expect(empOwnerEdit.status).toBe(200);
    expect(empOwnerEdit.body.data.phone).toBe('+15551234567');

    const changeOwner = await request(app)
      .patch(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ owner_user_id: managerA.user.id });
    expect(changeOwner.status).toBe(200);

    const removeOwner = await request(app)
      .delete(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(removeOwner.status).toBe(200);
    expect(removeOwner.body.data.owner_user_id).toBeNull();

    await request(app)
      .put(`/api/v1/clients/${clientAlphaId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ owner_user_id: empOwnerA.user.id });

    const activityRes = await request(app)
      .get(`/api/v1/clients/${clientAlphaId}/activity`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(activityRes.status).toBe(200);
    const actions = activityRes.body.data.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'CLIENT_OWNER_ASSIGNED',
        'CLIENT_OWNER_CHANGED',
        'CLIENT_OWNER_REMOVED',
      ])
    );
  });

  test('enforces direct client user access levels (VIEW, EDIT, MANAGE), revocation history, and VIEWER cap', async () => {
    const grantEdit = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empEditA.user.id, access_level: 'EDIT' });
    expect(grantEdit.status).toBe(201);
    expect(grantEdit.body.data.access_level).toBe('EDIT');

    const dupGrant = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empEditA.user.id, access_level: 'VIEW' });
    expect(dupGrant.status).toBe(409);

    const grantManage = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empManageA.user.id, access_level: 'MANAGE' });
    expect(grantManage.status).toBe(201);

    const viewerEscalation = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: viewerA.user.id, access_level: 'EDIT' });
    expect(viewerEscalation.status).toBe(400);

    const suspGrant = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: suspendedEmpA.id, access_level: 'VIEW' });
    expect(suspGrant.status).toBe(400);

    const myAccessEdit = await request(app)
      .get(`/api/v1/clients/${clientBetaId}/my-access`)
      .set('Authorization', `Bearer ${empEditA.token}`);
    expect(myAccessEdit.status).toBe(200);
    expect(myAccessEdit.body.data.effective_access_level).toBe('EDIT');
    expect(myAccessEdit.body.data.can_edit_client).toBe(true);
    expect(myAccessEdit.body.data.can_manage_client).toBe(false);

    const editAllowed = await request(app)
      .patch(`/api/v1/clients/${clientBetaId}`)
      .set('Authorization', `Bearer ${empEditA.token}`)
      .send({ status: 'paused' });
    expect(editAllowed.status).toBe(200);

    const viewerPatchBlocked = await request(app)
      .patch(`/api/v1/clients/${clientBetaId}`)
      .set('Authorization', `Bearer ${viewerA.token}`)
      .send({ status: 'active' });
    expect(viewerPatchBlocked.status).toBe(403);

    const editCannotManage = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${empEditA.token}`)
      .send({ user_id: empOutsideA.user.id, access_level: 'VIEW' });
    expect(editCannotManage.status).toBe(403);

    const manageCanGrantView = await request(app)
      .post(`/api/v1/clients/${clientBetaId}/access`)
      .set('Authorization', `Bearer ${empManageA.token}`)
      .send({ user_id: empOutsideA.user.id, access_level: 'VIEW' });
    expect(manageCanGrantView.status).toBe(201);

    const viewCannotEdit = await request(app)
      .patch(`/api/v1/clients/${clientBetaId}`)
      .set('Authorization', `Bearer ${empOutsideA.token}`)
      .send({ status: 'active' });
    expect(viewCannotEdit.status).toBe(403);

    const downgrade = await request(app)
      .patch(`/api/v1/clients/${clientBetaId}/access/${empEditA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ access_level: 'VIEW' });
    expect(downgrade.status).toBe(200);

    const editBlockedAfterDowngrade = await request(app)
      .patch(`/api/v1/clients/${clientBetaId}`)
      .set('Authorization', `Bearer ${empEditA.token}`)
      .send({ status: 'active' });
    expect(editBlockedAfterDowngrade.status).toBe(403);

    const revokeOutside = await request(app)
      .delete(`/api/v1/clients/${clientBetaId}/access/${empOutsideA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(revokeOutside.status).toBe(200);
    expect(revokeOutside.body.data.status).toBe('REVOKED');

    const deniedAfterRevoke = await request(app)
      .get(`/api/v1/clients/${clientBetaId}`)
      .set('Authorization', `Bearer ${empOutsideA.token}`);
    expect(deniedAfterRevoke.status).toBe(403);

    const revokedHistory = await request(app)
      .get(`/api/v1/clients/${clientBetaId}/access?status=REVOKED`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(revokedHistory.status).toBe(200);
    expect(
      revokedHistory.body.data.some(
        (m) => m.user_id === empOutsideA.user.id && m.status === 'REVOKED'
      )
    ).toBe(true);

    const overviewAfterAccess = await request(app)
      .get(`/api/v1/clients/${clientBetaId}/overview`)
      .set('Authorization', `Bearer ${empEditA.token}`);
    expect(overviewAfterAccess.status).toBe(200);

    const overviewBlockedForOutside = await request(app)
      .get(`/api/v1/clients/${clientBetaId}/overview`)
      .set('Authorization', `Bearer ${empOutsideA.token}`);
    expect(overviewBlockedForOutside.status).toBe(403);
  });

  test('enforces team-based VIEW access, active team validation, membership lifecycle, and cross-agency isolation', async () => {
    const assignInactiveTeam = await request(app)
      .post(`/api/v1/clients/${clientGammaId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamInactiveId });
    expect(assignInactiveTeam.status).toBe(400);

    const assignCrossTeam = await request(app)
      .post(`/api/v1/clients/${clientGammaId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamBId });
    expect(assignCrossTeam.status).toBe(404);

    const assignMkt = await request(app)
      .post(`/api/v1/clients/${clientGammaId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamMarketingId });
    expect(assignMkt.status).toBe(201);
    expect(assignMkt.body.data.team.department.name).toBe('Client Success');

    const dupTeam = await request(app)
      .post(`/api/v1/clients/${clientGammaId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamMarketingId });
    expect(dupTeam.status).toBe(409);

    const teamMemberList = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(teamMemberList.status).toBe(200);
    expect(teamMemberList.body.data.map((c) => c.id)).toContain(clientGammaId);

    const teamMemberAccess = await request(app)
      .get(`/api/v1/clients/${clientGammaId}/my-access`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(teamMemberAccess.status).toBe(200);
    expect(teamMemberAccess.body.data.effective_access_level).toBe('VIEW');
    expect(teamMemberAccess.body.data.sources).toContain('TEAM_ACCESS');

    const teamMemberCannotEdit = await request(app)
      .patch(`/api/v1/clients/${clientGammaId}`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`)
      .send({ name: 'Team Hijack' });
    expect(teamMemberCannotEdit.status).toBe(403);

    const teamMemberCanNote = await request(app)
      .post(`/api/v1/clients/${clientGammaId}/notes`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`)
      .send({ content: 'Marketing onboarding kickoff notes' });
    expect(teamMemberCanNote.status).toBe(201);

    const teamClients = await request(app)
      .get(`/api/v1/teams/${teamMarketingId}/clients`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(teamClients.status).toBe(200);
    expect(teamClients.body.data.map((c) => c.id)).toEqual([clientGammaId]);

    await request(app)
      .delete(`/api/v1/teams/${teamMarketingId}/members/${empTeamMemberA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const afterLeavingTeam = await request(app)
      .get(`/api/v1/clients/${clientGammaId}`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(afterLeavingTeam.status).toBe(403);

    await request(app)
      .post(`/api/v1/teams/${teamMarketingId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empTeamMemberA.user.id });

    await request(app)
      .patch(`/api/v1/teams/${teamMarketingId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const afterTeamDeactivate = await request(app)
      .get(`/api/v1/clients/${clientGammaId}`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(afterTeamDeactivate.status).toBe(403);

    await request(app)
      .patch(`/api/v1/teams/${teamMarketingId}/activate`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const afterTeamReactivate = await request(app)
      .get(`/api/v1/clients/${clientGammaId}`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(afterTeamReactivate.status).toBe(200);

    const removeTeamRes = await request(app)
      .delete(`/api/v1/clients/${clientGammaId}/teams/${teamMarketingId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(removeTeamRes.status).toBe(200);
    expect(removeTeamRes.body.data.status).toBe('REMOVED');

    const afterRemoveTeam = await request(app)
      .get(`/api/v1/clients/${clientGammaId}`)
      .set('Authorization', `Bearer ${empTeamMemberA.token}`);
    expect(afterRemoveTeam.status).toBe(403);

    const archivedClientRes = await request(app)
      .get(`/api/v1/clients/${clientArchivedId}/owner`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archivedClientRes.status).toBe(404);

    const crossAgencyRead = await request(app)
      .get(`/api/v1/clients/${clientBId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyRead.status).toBe(404);

    const crossAgencyTeamRead = await request(app)
      .get(`/api/v1/teams/${teamBId}/clients`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyTeamRead.status).toBe(404);

    const notesPreserved = await request(app)
      .get(`/api/v1/clients/${clientGammaId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(notesPreserved.status).toBe(200);
    expect(notesPreserved.body.data.length).toBe(1);
  });
});
