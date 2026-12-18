import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginAgent = async (email) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: PASSWORD,
  });
  return {
    token: res.body?.data?.accessToken,
    user: res.body?.data?.user,
  };
};

describe('Phase 3: Department Management, Team Management, Memberships & Team Managers', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let managerA;
  let empA1;
  let empA2;
  let viewerA;
  let suspendedEmpA;
  let adminB;
  let empB;

  let deptDevId;
  let deptMktId;
  let deptBId;
  let teamBackendId;
  let teamFrontendId;
  let teamSeoId;
  let teamBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Org_Agency_A__',
      name: 'Org Admin A',
      email: 'org-admin-a@test.local',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Org_Agency_B__',
      name: 'Org Admin B',
      email: 'org-admin-b@test.local',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAgent('org-admin-a@test.local');
    adminB = await loginAgent('org-admin-b@test.local');

    const createMember = async (token, name, email, role) => {
      const created = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(created.status).toBe(201);
      return created.body.data.id;
    };

    await createMember(adminA.token, 'Org Manager A', 'org-mgr-a@test.local', 'MANAGER');
    await createMember(adminA.token, 'Org Emp A1', 'org-emp-a1@test.local', 'EMPLOYEE');
    await createMember(adminA.token, 'Org Emp A2', 'org-emp-a2@test.local', 'EMPLOYEE');
    await createMember(adminA.token, 'Org Viewer A', 'org-viewer-a@test.local', 'VIEWER');
    const suspId = await createMember(
      adminA.token,
      'Org Suspended A',
      'org-susp-a@test.local',
      'EMPLOYEE'
    );
    await createMember(adminB.token, 'Org Emp B', 'org-emp-b@test.local', 'EMPLOYEE');

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    await request(app)
      .patch(`/api/v1/auth/users/${suspId}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    managerA = await loginAgent('org-mgr-a@test.local');
    empA1 = await loginAgent('org-emp-a1@test.local');
    empA2 = await loginAgent('org-emp-a2@test.local');
    viewerA = await loginAgent('org-viewer-a@test.local');
    suspendedEmpA = { id: suspId };
    empB = await loginAgent('org-emp-b@test.local');
  });

  afterAll(async () => {
    const ids = [agencyAId, agencyBId].filter(Boolean);
    for (const agencyId of ids) {
      await prisma.team_managers.deleteMany({ where: { agency_id: agencyId } });
      await prisma.team_memberships.deleteMany({ where: { agency_id: agencyId } });
      await prisma.teams.deleteMany({ where: { agency_id: agencyId } });
      await prisma.departments.deleteMany({ where: { agency_id: agencyId } });
      await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
      await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: agencyId } });
      await prisma.users.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agencies.delete({ where: { id: agencyId } });
    }
    await prisma.security_events.deleteMany({ where: { agency_id: { in: ids } } });
    await prisma.$disconnect();
  });

  test('creates, lists, updates, activates/deactivates departments with uniqueness and agency isolation', async () => {
    const devRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Development', description: 'Product engineering teams' });
    expect(devRes.status).toBe(201);
    expect(devRes.body.data.agency_id).toBe(agencyAId.toString());
    expect(devRes.body.data.status).toBe('ACTIVE');
    deptDevId = devRes.body.data.id;

    const mktRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Marketing' });
    expect(mktRes.status).toBe(201);
    deptMktId = mktRes.body.data.id;

    const dupDept = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'development' });
    expect(dupDept.status).toBe(409);

    const injectedAgency = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Design', agency_id: agencyBId.toString() });
    expect(injectedAgency.status).toBe(400);

    const deptB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Development' });
    expect(deptB.status).toBe(201);
    deptBId = deptB.body.data.id;

    expect(
      (
        await request(app)
          .post('/api/v1/departments')
          .set('Authorization', `Bearer ${managerA.token}`)
          .send({ name: 'Unauthorized Dept' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/departments/${deptDevId}`)
          .set('Authorization', `Bearer ${viewerA.token}`)
          .send({ name: 'Viewer Hack' })
      ).status
    ).toBe(403);

    const crossGet = await request(app)
      .get(`/api/v1/departments/${deptBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossGet.status).toBe(404);

    const invalidId = await request(app)
      .get('/api/v1/departments/not-an-id')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(invalidId.status).toBe(400);

    const updatedDept = await request(app)
      .patch(`/api/v1/departments/${deptMktId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ description: 'Growth & brand campaigns' });
    expect(updatedDept.status).toBe(200);
    expect(updatedDept.body.data.description).toBe('Growth & brand campaigns');

    const deactivated = await request(app)
      .patch(`/api/v1/departments/${deptMktId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.status).toBe('INACTIVE');

    const reactivated = await request(app)
      .patch(`/api/v1/departments/${deptMktId}/activate`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.status).toBe('ACTIVE');
  });

  test('creates, updates, moves, and enforces department boundaries for teams', async () => {
    const backendRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        department_id: deptDevId,
        name: 'Backend Team',
        description: 'APIs and database',
      });
    expect(backendRes.status).toBe(201);
    teamBackendId = backendRes.body.data.id;

    const frontendRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        department_id: deptDevId,
        name: 'Frontend Team',
      });
    expect(frontendRes.status).toBe(201);
    teamFrontendId = frontendRes.body.data.id;

    const seoRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        department_id: deptMktId,
        name: 'SEO Team',
      });
    expect(seoRes.status).toBe(201);
    teamSeoId = seoRes.body.data.id;

    const dupTeam = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptDevId, name: 'backend team' });
    expect(dupTeam.status).toBe(409);

    const sameNameOtherDept = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptMktId, name: 'Backend Team' });
    expect(sameNameOtherDept.status).toBe(201);
    const movableTeamId = sameNameOtherDept.body.data.id;

    const crossDeptTeam = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptBId, name: 'Sneaky Team' });
    expect(crossDeptTeam.status).toBe(404);

    const teamBRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ department_id: deptBId, name: 'Agency B Core' });
    expect(teamBRes.status).toBe(201);
    teamBId = teamBRes.body.data.id;

    const moveDuplicateCollision = await request(app)
      .patch(`/api/v1/teams/${movableTeamId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptDevId });
    expect(moveDuplicateCollision.status).toBe(409);

    const renameAndMove = await request(app)
      .patch(`/api/v1/teams/${movableTeamId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptDevId, name: 'Platform Team' });
    expect(renameAndMove.status).toBe(200);
    expect(renameAndMove.body.data.department_id).toBe(deptDevId);

    const empCreateTeam = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${empA1.token}`)
      .send({ department_id: deptDevId, name: 'Emp Denied' });
    expect(empCreateTeam.status).toBe(403);

    await expect(
      prisma.departments.delete({ where: { id: BigInt(deptDevId) } })
    ).rejects.toThrow();
  });

  test('manages team memberships with duplicate prevention, cross-agency/suspended rejection, soft-removal and re-add', async () => {
    const add1 = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ user_id: empA1.user.id });
    expect(add1.status).toBe(201);
    expect(add1.body.data.status).toBe('ACTIVE');

    const addMultiTeam = await request(app)
      .post(`/api/v1/teams/${teamFrontendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empA1.user.id });
    expect(addMultiTeam.status).toBe(201);

    const dupMember = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empA1.user.id });
    expect(dupMember.status).toBe(409);

    const crossAgencyMember = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empB.user.id });
    expect(crossAgencyMember.status).toBe(404);

    const suspendedMember = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: suspendedEmpA.id });
    expect(suspendedMember.status).toBe(400);

    const pauseStatus = await request(app)
      .patch(`/api/v1/teams/${teamBackendId}/members/${empA1.user.id}/status`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ status: 'INACTIVE' });
    expect(pauseStatus.status).toBe(200);
    expect(pauseStatus.body.data.status).toBe('INACTIVE');

    const emp1Teams = await request(app)
      .get(`/api/v1/users/${empA1.user.id}/teams`)
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(emp1Teams.status).toBe(200);
    expect(emp1Teams.body.data).toHaveLength(2);

    const removed = await request(app)
      .delete(`/api/v1/teams/${teamFrontendId}/members/${empA1.user.id}`)
      .set('Authorization', `Bearer ${managerA.token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data.status).toBe('REMOVED');

    const userStillExists = await prisma.users.findUnique({
      where: { id: BigInt(empA1.user.id) },
    });
    expect(userStillExists).not.toBeNull();

    const reAdded = await request(app)
      .post(`/api/v1/teams/${teamFrontendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empA1.user.id });
    expect(reAdded.status).toBe(201);
    expect(reAdded.body.data.status).toBe('ACTIVE');

    const deactTeam = await request(app)
      .patch(`/api/v1/teams/${teamFrontendId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(deactTeam.status).toBe(200);

    const membersAfterDeactivate = await request(app)
      .get(`/api/v1/teams/${teamFrontendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(membersAfterDeactivate.status).toBe(200);
    expect(membersAfterDeactivate.body.data).toHaveLength(1);

    const addToInactiveTeam = await request(app)
      .post(`/api/v1/teams/${teamFrontendId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empA2.user.id });
    expect(addToInactiveTeam.status).toBe(400);

    await request(app)
      .patch(`/api/v1/teams/${teamFrontendId}/activate`)
      .set('Authorization', `Bearer ${adminA.token}`);
  });

  test('assigns/removes team managers without changing agency role and scopes employee/viewer visibility', async () => {
    const assignMgr1 = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: managerA.user.id });
    expect(assignMgr1.status).toBe(201);

    const assignMgr2 = await request(app)
      .post(`/api/v1/teams/${teamFrontendId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: managerA.user.id });
    expect(assignMgr2.status).toBe(201);

    const assignAdminAsMgr = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: adminA.user.id });
    expect(assignAdminAsMgr.status).toBe(201);

    const assignEmpAsMgr = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empA1.user.id });
    expect(assignEmpAsMgr.status).toBe(400);

    const assignSuspAsMgr = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: suspendedEmpA.id });
    expect(assignSuspAsMgr.status).toBe(400);

    const mgrAttemptAssign = await request(app)
      .post(`/api/v1/teams/${teamSeoId}/managers`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ user_id: managerA.user.id });
    expect(mgrAttemptAssign.status).toBe(403);

    const mgrMembership = await prisma.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: BigInt(managerA.user.id),
          agency_id: agencyAId,
        },
      },
    });
    expect(mgrMembership.role).toBe('MANAGER');

    const empDepts = await request(app)
      .get('/api/v1/departments')
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empDepts.status).toBe(200);
    expect(empDepts.body.data.map((d) => d.id)).toEqual([deptDevId]);

    const empUnassignedDept = await request(app)
      .get(`/api/v1/departments/${deptMktId}`)
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empUnassignedDept.status).toBe(403);

    const empUnassignedTeam = await request(app)
      .get(`/api/v1/teams/${teamSeoId}`)
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empUnassignedTeam.status).toBe(403);

    const empOtherUserTeams = await request(app)
      .get(`/api/v1/users/${empA2.user.id}/teams`)
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empOtherUserTeams.status).toBe(403);

    const viewerTeams = await request(app)
      .get('/api/v1/teams')
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(viewerTeams.status).toBe(200);
    expect(viewerTeams.body.data.some((t) => t.id === teamBId)).toBe(false);

    const viewerMutate = await request(app)
      .post(`/api/v1/teams/${teamBackendId}/members`)
      .set('Authorization', `Bearer ${viewerA.token}`)
      .send({ user_id: empA2.user.id });
    expect(viewerMutate.status).toBe(403);

    const crossAgencyTeamMembers = await request(app)
      .get(`/api/v1/teams/${teamBId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyTeamMembers.status).toBe(404);

    const removedMgr = await request(app)
      .delete(`/api/v1/teams/${teamBackendId}/managers/${adminA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(removedMgr.status).toBe(200);
    expect(removedMgr.body.data.removed).toBe(true);
  });
});
