import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const isoDateOffset = (days) => {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
};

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
    await prisma.task_team_assignments.deleteMany({ where: { agency_id: agencyId } });
    await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
    await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
    await prisma.client_team_memberships.deleteMany({ where: { agency_id: agencyId } });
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

describe('Phase 7: Reporting, Analytics & Agency Dashboard', () => {
  let agencyAId;
  let agencyBId;
  let emptyAgencyId;

  let adminA;
  let engMgrA;
  let mktMgrA;
  let empDevA;
  let empMktA;
  let empRevokeA;
  let empSuspendedA;
  let viewerA;
  let adminB;
  let emptyAdmin;

  let deptEngId;
  let deptMktId;
  let teamBeId;
  let teamFeId;
  let teamSeoId;
  let teamInactiveId;
  let teamBId;
  let deptBId;

  let clientAlphaId;
  let clientRestrictedId;
  let clientRevokeId;
  let clientArchivedId;
  let clientBId;

  let taskSharedSameDeptId;
  let taskDoneTrackedId;
  let taskDoneUntrackedId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: {
        name: {
          in: [
            '__Phase7_Agency_A__',
            '__Phase7_Agency_B__',
            '__Phase7_Empty_Agency__',
          ],
        },
      },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const [regA, regB, regEmpty] = await Promise.all([
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__Phase7_Agency_A__',
        name: 'P7 Admin A',
        email: 'p7-admin-a@analytics.test',
        password: PASSWORD,
      }),
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__Phase7_Agency_B__',
        name: 'P7 Admin B',
        email: 'p7-admin-b@analytics.test',
        password: PASSWORD,
      }),
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__Phase7_Empty_Agency__',
        name: 'P7 Empty Admin',
        email: 'p7-empty@analytics.test',
        password: PASSWORD,
      }),
    ]);

    agencyAId = BigInt(regA.body.data.user.agency_id);
    agencyBId = BigInt(regB.body.data.user.agency_id);
    emptyAgencyId = BigInt(regEmpty.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId, emptyAgencyId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginUser('p7-admin-a@analytics.test');
    adminB = await loginUser('p7-admin-b@analytics.test');
    emptyAdmin = await loginUser('p7-empty@analytics.test');

    const createMember = async (name, email, role) => {
      const res = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(res.status).toBe(201);
      return res.body.data.id;
    };

    await createMember('Eng Manager A', 'p7-eng-mgr@analytics.test', 'MANAGER');
    await createMember('Mkt Manager A', 'p7-mkt-mgr@analytics.test', 'MANAGER');
    await createMember('Dev Emp A', 'p7-dev-emp@analytics.test', 'EMPLOYEE');
    await createMember('Mkt Emp A', 'p7-mkt-emp@analytics.test', 'EMPLOYEE');
    await createMember('Revoke Emp A', 'p7-revoke-emp@analytics.test', 'EMPLOYEE');
    const suspId = await createMember(
      'Suspended Emp A',
      'p7-susp-emp@analytics.test',
      'EMPLOYEE'
    );
    await createMember('Viewer A', 'p7-viewer@analytics.test', 'VIEWER');

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    await request(app)
      .patch(`/api/v1/auth/users/${suspId}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    engMgrA = await loginUser('p7-eng-mgr@analytics.test');
    mktMgrA = await loginUser('p7-mkt-mgr@analytics.test');
    empDevA = await loginUser('p7-dev-emp@analytics.test');
    empMktA = await loginUser('p7-mkt-emp@analytics.test');
    empRevokeA = await loginUser('p7-revoke-emp@analytics.test');
    empSuspendedA = { id: suspId };
    viewerA = await loginUser('p7-viewer@analytics.test');

    const dEng = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Engineering' });
    deptEngId = dEng.body.data.id;

    const dMkt = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Marketing' });
    deptMktId = dMkt.body.data.id;

    const dB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Dept' });
    deptBId = dB.body.data.id;

    const tBe = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Backend Team', department_id: deptEngId });
    teamBeId = tBe.body.data.id;

    const tFe = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Frontend Team', department_id: deptEngId });
    teamFeId = tFe.body.data.id;

    const tSeo = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'SEO Team', department_id: deptMktId });
    teamSeoId = tSeo.body.data.id;

    const tInact = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Retired Team', department_id: deptEngId });
    teamInactiveId = tInact.body.data.id;

    const tB = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Team', department_id: deptBId });
    teamBId = tB.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empDevA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamFeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empDevA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamSeoId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empMktA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: engMgrA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamFeId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: engMgrA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamSeoId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: mktMgrA.user.id });

    const cAlpha = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Alpha' });
    clientAlphaId = cAlpha.body.data.id;

    const cRest = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Restricted' });
    clientRestrictedId = cRest.body.data.id;

    const cRev = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Revocable' });
    clientRevokeId = cRev.body.data.id;

    const cArch = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Client Archived' });
    clientArchivedId = cArch.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Client B' });
    clientBId = cB.body.data.id;

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empDevA.user.id, access_level: 'VIEW' });

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empMktA.user.id, access_level: 'EDIT' });

    await request(app)
      .post(`/api/v1/clients/${clientRevokeId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empRevokeA.user.id, access_level: 'VIEW' });

    await request(app)
      .post(`/api/v1/clients/${clientRestrictedId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empMktA.user.id, access_level: 'EDIT' });

    const t1 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Shared BE + FE Overdue',
        priority: 'high',
        status: 'in_progress',
        due_date: isoDateOffset(-3),
        team_ids: [teamBeId, teamFeId],
      });
    expect(t1.status).toBe(201);
    taskSharedSameDeptId = t1.body.data.id;

    const t2 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Completed API Work',
        priority: 'medium',
        status: 'todo',
        due_date: isoDateOffset(2),
        assigned_to: empDevA.user.id,
        team_ids: [teamBeId],
      });
    expect(t2.status).toBe(201);
    taskDoneTrackedId = t2.body.data.id;

    await request(app)
      .patch(`/api/v1/tasks/${taskDoneTrackedId}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'done' });

    const t3 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Created Directly Done',
        priority: 'low',
        status: 'done',
        assigned_to: empDevA.user.id,
      });
    expect(t3.status).toBe(201);
    taskDoneUntrackedId = t3.body.data.id;

    const t4 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Cross Dept Campaign Sync',
        priority: 'high',
        status: 'todo',
        due_date: isoDateOffset(3),
        assigned_to: empMktA.user.id,
        team_ids: [teamBeId, teamSeoId],
      });
    expect(t4.status).toBe(201);

    const t5 = await request(app)
      .post(`/api/v1/clients/${clientRestrictedId}/tasks`)
      .set('Authorization', `Bearer ${mktMgrA.token}`)
      .send({
        title: 'SEO Audit Due Soon',
        priority: 'medium',
        status: 'todo',
        due_date: isoDateOffset(4),
        assigned_to: empMktA.user.id,
        team_ids: [teamSeoId],
      });
    expect(t5.status).toBe(201);

    const t6 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Legacy Retired Team Task',
        priority: 'low',
        status: 'todo',
        team_ids: [teamInactiveId],
      });
    expect(t6.status).toBe(201);

    await request(app)
      .patch(`/api/v1/teams/${teamInactiveId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);

    await request(app)
      .post(`/api/v1/clients/${clientArchivedId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Should Exclude When Client Archived',
        priority: 'high',
        status: 'todo',
        due_date: isoDateOffset(-5),
      });

    const archRes = await request(app)
      .patch(`/api/v1/clients/${clientArchivedId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archRes.status).toBe(200);

    await request(app)
      .post(`/api/v1/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        title: 'Agency B Secret Task',
        priority: 'high',
        status: 'todo',
        team_ids: [teamBId],
      });
  }, 45000);

  afterAll(async () => {
    await cleanupAgencies([agencyAId, agencyBId, emptyAgencyId].filter(Boolean));
    await prisma.$disconnect();
  });

  test('empty agency dataset returns zeroed metrics and null completion average', async () => {
    const res = await request(app)
      .get('/api/v1/analytics/agency')
      .set('Authorization', `Bearer ${emptyAdmin.token}`);

    expect(res.status).toBe(200);
    const { organizationCounts, summary, statusDistribution, priorityDistribution } =
      res.body.data;

    expect(organizationCounts.activeClients).toBe(0);
    expect(organizationCounts.activeEmployees).toBe(1);
    expect(organizationCounts.activeDepartments).toBe(0);
    expect(organizationCounts.activeTeams).toBe(0);

    expect(summary.totalTasks).toBe(0);
    expect(summary.completedTasks).toBe(0);
    expect(summary.overdueTasks).toBe(0);
    expect(summary.dueSoonTasks).toBe(0);
    expect(summary.completionRate).toBe(0);
    expect(summary.overdueRate).toBe(0);
    expect(summary.avgCompletionHours).toBeNull();
    expect(statusDistribution.map((s) => s.count)).toEqual([0, 0, 0]);
    expect(priorityDistribution.map((p) => p.count)).toEqual([0, 0, 0]);
  });

  test('agency overview accurately aggregates counts, excludes archived clients/suspended users/inactive teams, and avoids double counting', async () => {
    const res = await request(app)
      .get('/api/v1/analytics/agency')
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(res.status).toBe(200);
    const { organizationCounts, summary, statusDistribution, priorityDistribution, overdueTasks, upcomingDeadlines } =
      res.body.data;

    expect(organizationCounts.activeClients).toBe(3);
    expect(organizationCounts.archivedClients).toBe(1);
    expect(organizationCounts.activeEmployees).toBe(7);
    expect(organizationCounts.suspendedEmployees).toBe(1);
    expect(organizationCounts.activeDepartments).toBe(2);
    expect(organizationCounts.activeTeams).toBe(3);
    expect(organizationCounts.inactiveTeams).toBe(1);

    expect(summary.totalTasks).toBe(6);
    expect(summary.completedTasks).toBe(2);
    expect(summary.inProgressTasks).toBe(1);
    expect(summary.pendingTasks).toBe(3);
    expect(summary.overdueTasks).toBe(1);
    expect(summary.dueSoonTasks).toBe(2);
    expect(summary.withoutAssignee).toBe(2);
    expect(summary.withoutDueDate).toBe(2);
    expect(summary.completedSampleSize).toBe(1);
    expect(summary.untrackedCompletedCount).toBe(1);
    expect(typeof summary.avgCompletionHours).toBe('number');
    expect(summary.completionRate).toBe(33.3);
    expect(summary.overdueRate).toBe(16.7);

    const statusMap = Object.fromEntries(
      statusDistribution.map((s) => [s.status, s.count])
    );
    expect(statusMap).toEqual({ todo: 3, in_progress: 1, done: 2 });

    const prioMap = Object.fromEntries(
      priorityDistribution.map((p) => [p.priority, p.count])
    );
    expect(prioMap).toEqual({ high: 2, medium: 2, low: 2 });

    expect(overdueTasks.items.map((t) => t.id)).toEqual([taskSharedSameDeptId]);
    expect(upcomingDeadlines.items.length).toBe(2);
  });

  test('non-admin roles are forbidden from /analytics/agency', async () => {
    for (const actor of [engMgrA, empDevA, viewerA]) {
      const res = await request(app)
        .get('/api/v1/analytics/agency')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(res.status).toBe(403);
    }
  });

  test('performance analytics validates date boundaries and supports filtering', async () => {
    const badRange = await request(app)
      .get('/api/v1/analytics/performance?start_date=2026-12-20&end_date=2026-12-10')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(badRange.status).toBe(400);

    const badDate = await request(app)
      .get('/api/v1/analytics/performance?start_date=2026-02-30')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(badDate.status).toBe(400);

    const today = isoDateOffset(0);
    const filtered = await request(app)
      .get(
        `/api/v1/analytics/performance?start_date=${today}&end_date=${today}&priority=high&department_id=${deptEngId}`
      )
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(filtered.status).toBe(200);
    expect(filtered.body.data.summary.totalTasks).toBe(2);
    expect(filtered.body.data.trends).toBeUndefined();
  });

  test('department and team analytics deduplicate same-department multi-team tasks and exclude inactive teams', async () => {
    const deptRes = await request(app)
      .get('/api/v1/analytics/departments')
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(deptRes.status).toBe(200);
    expect(deptRes.body.data.multiDepartmentOverlapCount).toBe(1);

    const engDept = deptRes.body.data.departments.find(
      (d) => d.department_id === deptEngId
    );
    expect(engDept).toBeTruthy();
    expect(engDept.activeTeamCount).toBe(2);
    expect(engDept.teamAssigned.total).toBe(3);
    expect(engDept.teamAssigned.unassignedWorkload).toBe(1);
    expect(engDept.totalUniqueTasks).toBe(4);
    expect(engDept.teams.some((t) => t.team_id === teamInactiveId)).toBe(false);

    const teamRes = await request(app)
      .get('/api/v1/analytics/teams')
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(teamRes.status).toBe(200);
    expect(teamRes.body.data.teams.some((t) => t.team_id === teamInactiveId)).toBe(false);

    const beTeam = teamRes.body.data.teams.find((t) => t.team_id === teamBeId);
    const feTeam = teamRes.body.data.teams.find((t) => t.team_id === teamFeId);

    expect(beTeam.summary.totalAssignedTasks).toBe(3);
    expect(beTeam.summary.unassignedIndividualCount).toBe(1);
    expect(feTeam.summary.totalAssignedTasks).toBe(1);
    expect(feTeam.summary.unassignedIndividualCount).toBe(1);

    const feDevMember = feTeam.members.find((m) => m.user_id === empDevA.user.id);
    expect(feDevMember.assignedTeamTasks).toBe(0);
  });

  test('manager access restrictions scope departments, teams, and employees to permitted assignments', async () => {
    const mgrDepts = await request(app)
      .get('/api/v1/analytics/departments')
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(mgrDepts.status).toBe(200);
    expect(mgrDepts.body.data.departments.map((d) => d.department_id)).toEqual([
      deptEngId,
    ]);

    const forbiddenDept = await request(app)
      .get(`/api/v1/analytics/departments/${deptMktId}`)
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(forbiddenDept.status).toBe(403);

    const forbiddenTeam = await request(app)
      .get(`/api/v1/analytics/teams/${teamSeoId}`)
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(forbiddenTeam.status).toBe(403);

    const forbiddenPerfTeam = await request(app)
      .get(`/api/v1/analytics/performance?team_id=${teamSeoId}`)
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(forbiddenPerfTeam.status).toBe(403);

    const allowedEmp = await request(app)
      .get(`/api/v1/analytics/employees/${empDevA.user.id}`)
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(allowedEmp.status).toBe(200);
    expect(allowedEmp.body.data.employee.assignedWorkload.total).toBe(2);

    const forbiddenEmp = await request(app)
      .get(`/api/v1/analytics/employees/${empMktA.user.id}`)
      .set('Authorization', `Bearer ${engMgrA.token}`);
    expect(forbiddenEmp.status).toBe(403);
  });

  test('employee analytics separate created vs assigned workload and enforce strict self-only employee rules', async () => {
    const selfList = await request(app)
      .get('/api/v1/analytics/employees')
      .set('Authorization', `Bearer ${empDevA.token}`);
    expect(selfList.status).toBe(200);
    expect(selfList.body.data.employees.length).toBe(1);
    expect(selfList.body.data.employees[0].user_id).toBe(empDevA.user.id);
    expect(selfList.body.data.notice).toMatch(/not represent/i);

    const mktMgrSelf = await request(app)
      .get(`/api/v1/analytics/employees/${mktMgrA.user.id}`)
      .set('Authorization', `Bearer ${mktMgrA.token}`);
    expect(mktMgrSelf.status).toBe(200);
    expect(mktMgrSelf.body.data.employee.assignedWorkload.total).toBe(0);
    expect(mktMgrSelf.body.data.employee.createdActivity.totalCreated).toBe(1);

    const empForbiddenOther = await request(app)
      .get(`/api/v1/analytics/employees/${empMktA.user.id}`)
      .set('Authorization', `Bearer ${empDevA.token}`);
    expect(empForbiddenOther.status).toBe(403);

    const viewerForbidden = await request(app)
      .get('/api/v1/analytics/employees')
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(viewerForbidden.status).toBe(403);

    const adminEmployees = await request(app)
      .get('/api/v1/analytics/employees')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(adminEmployees.status).toBe(200);
    expect(
      adminEmployees.body.data.employees.some(
        (e) => e.user_id === empSuspendedA.id
      )
    ).toBe(false);
  });

  test('client analytics enforce Phase 5 visibility, revoked access, archived exclusion, and cross-agency isolation', async () => {
    const devClients = await request(app)
      .get('/api/v1/analytics/clients')
      .set('Authorization', `Bearer ${empDevA.token}`);
    expect(devClients.status).toBe(200);
    expect(devClients.body.data.clients.map((c) => c.client_id)).toEqual([
      clientAlphaId,
    ]);
    expect(devClients.body.data.clients[0].totalTasks).toBe(4);

    const devRestricted = await request(app)
      .get(`/api/v1/analytics/clients/${clientRestrictedId}`)
      .set('Authorization', `Bearer ${empDevA.token}`);
    expect(devRestricted.status).toBe(403);

    const revBefore = await request(app)
      .get(`/api/v1/analytics/clients/${clientRevokeId}`)
      .set('Authorization', `Bearer ${empRevokeA.token}`);
    expect(revBefore.status).toBe(200);

    await request(app)
      .delete(`/api/v1/clients/${clientRevokeId}/access/${empRevokeA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const revAfter = await request(app)
      .get(`/api/v1/analytics/clients/${clientRevokeId}`)
      .set('Authorization', `Bearer ${empRevokeA.token}`);
    expect(revAfter.status).toBe(403);

    const archivedClient = await request(app)
      .get(`/api/v1/analytics/clients/${clientArchivedId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archivedClient.status).toBe(404);

    const crossClient = await request(app)
      .get(`/api/v1/analytics/clients/${clientBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossClient.status).toBe(404);

    const crossDept = await request(app)
      .get(`/api/v1/analytics/departments/${deptBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossDept.status).toBe(404);

    const crossTeam = await request(app)
      .get(`/api/v1/analytics/teams/${teamBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossTeam.status).toBe(404);

    const crossEmp = await request(app)
      .get(`/api/v1/analytics/employees/${adminB.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossEmp.status).toBe(404);
  });
});
