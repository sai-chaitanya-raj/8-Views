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
    await prisma.task_team_assignments.deleteMany({
      where: { agency_id: agencyId },
    });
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

describe('Phase 6: Advanced Task Assignment, Team Workflows & Workload', () => {
  let agencyAId;
  let agencyBId;

  let adminA;
  let managerWithTeamA;
  let teamLeadEmpA;
  let reportingMgrEmpA;
  let engDevA;
  let otherTeamDevA;
  let viewOnlyTeamMgrA;
  let revocableEmpA;
  let suspendedEmpA;
  let viewerA;
  let adminB;

  let deptId;
  let teamEngId;
  let teamDesignId;
  let teamInactiveId;
  let teamBId;

  let clientAlphaId;
  let clientViewOnlyId;
  let clientRevokeId;
  let clientBId;
  let taskBId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: {
        name: { in: ['__Phase6_Agency_A__', '__Phase6_Agency_B__'] },
      },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase6_Agency_A__',
      name: 'P6 Admin A',
      email: 'p6-admin-a@taskteam.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Phase6_Agency_B__',
      name: 'P6 Admin B',
      email: 'p6-admin-b@taskteam.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginUser('p6-admin-a@taskteam.test');
    adminB = await loginUser('p6-admin-b@taskteam.test');

    const createMember = async (name, email, role) => {
      const created = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(created.status).toBe(201);
      return created.body.data.id;
    };

    await createMember('Manager Lead', 'p6-mgr@taskteam.test', 'MANAGER');
    await createMember('Team Lead Mgr', 'p6-teamlead@taskteam.test', 'MANAGER');
    await createMember('Reporting Mgr Emp', 'p6-repmgr@taskteam.test', 'EMPLOYEE');
    await createMember('Eng Dev', 'p6-engdev@taskteam.test', 'EMPLOYEE');
    await createMember('Design Dev', 'p6-designdev@taskteam.test', 'EMPLOYEE');
    await createMember('ViewOnly Emp', 'p6-viewmgr@taskteam.test', 'EMPLOYEE');
    await createMember('Revocable Emp', 'p6-revocable@taskteam.test', 'EMPLOYEE');
    await createMember('Viewer Vera', 'p6-viewer@taskteam.test', 'VIEWER');
    const suspId = await createMember(
      'Suspended User',
      'p6-susp@taskteam.test',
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

    managerWithTeamA = await loginUser('p6-mgr@taskteam.test');
    teamLeadEmpA = await loginUser('p6-teamlead@taskteam.test');
    reportingMgrEmpA = await loginUser('p6-repmgr@taskteam.test');
    engDevA = await loginUser('p6-engdev@taskteam.test');
    otherTeamDevA = await loginUser('p6-designdev@taskteam.test');
    viewOnlyTeamMgrA = await loginUser('p6-viewmgr@taskteam.test');
    revocableEmpA = await loginUser('p6-revocable@taskteam.test');
    viewerA = await loginUser('p6-viewer@taskteam.test');
    suspendedEmpA = { id: suspId };

    const dRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Delivery' });
    deptId = dRes.body.data.id;

    const tEng = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptId, name: 'Engineering Team' });
    teamEngId = tEng.body.data.id;

    const tDes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptId, name: 'Design Team' });
    teamDesignId = tDes.body.data.id;

    const tInact = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ department_id: deptId, name: 'Retired Team' });
    teamInactiveId = tInact.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamEngId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: engDevA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamEngId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: revocableEmpA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamDesignId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: otherTeamDevA.user.id });

    const mgr1 = await request(app)
      .post(`/api/v1/teams/${teamEngId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: teamLeadEmpA.user.id });
    expect(mgr1.status).toBe(201);

    const mgr2 = await request(app)
      .post(`/api/v1/teams/${teamEngId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: managerWithTeamA.user.id });
    expect(mgr2.status).toBe(201);

    await request(app)
      .post(`/api/v1/teams/${teamEngId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: viewOnlyTeamMgrA.user.id });

    await request(app)
      .patch(`/api/v1/teams/${teamInactiveId}/deactivate`)
      .set('Authorization', `Bearer ${adminA.token}`);

    await request(app)
      .post(`/api/v1/hierarchy/users/${engDevA.user.id}/manager`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ manager_user_id: reportingMgrEmpA.user.id });

    const dB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Dept' });
    const tB = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ department_id: dB.body.data.id, name: 'Agency B Team' });
    teamBId = tB.body.data.id;

    const cAlpha = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Alpha Enterprise' });
    clientAlphaId = cAlpha.body.data.id;

    const cView = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'View Only Client' });
    clientViewOnlyId = cView.body.data.id;

    const cRev = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Revocable Access Client' });
    clientRevokeId = cRev.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Client B' });
    clientBId = cB.body.data.id;

    const tBTask = await request(app)
      .post(`/api/v1/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ title: 'Secret B Task' });
    taskBId = tBTask.body.data.id;

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: teamLeadEmpA.user.id, access_level: 'EDIT' });

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: reportingMgrEmpA.user.id, access_level: 'EDIT' });

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: engDevA.user.id, access_level: 'VIEW' });

    await request(app)
      .post(`/api/v1/clients/${clientViewOnlyId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: viewOnlyTeamMgrA.user.id, access_level: 'VIEW' });

    await request(app)
      .post(`/api/v1/clients/${clientRevokeId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: revocableEmpA.user.id, access_level: 'VIEW' });
  }, 30000);

  afterAll(async () => {
    await cleanupAgencies([agencyAId, agencyBId].filter(Boolean));
    await prisma.$disconnect();
  }, 30000);

  test('supports individual + team task creation, reassignment, removal, validation, and activity logging', async () => {
    const tIndOnly = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Individual Audit',
        assigned_to: engDevA.user.id,
        due_date: '2026-12-28',
        priority: 'high',
      });
    expect(tIndOnly.status).toBe(201);
    expect(tIndOnly.body.data.assigned_to).toBe(engDevA.user.id);
    expect(tIndOnly.body.data.teams).toEqual([]);

    const tTeamOnly = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Team Architecture Review',
        team_ids: [teamEngId],
        due_date: '2026-12-29',
        priority: 'medium',
      });
    expect(tTeamOnly.status).toBe(201);
    expect(tTeamOnly.body.data.assigned_to).toBeNull();
    expect(tTeamOnly.body.data.teams.map((t) => t.id)).toEqual([teamEngId]);
    const teamTaskId = tTeamOnly.body.data.id;

    const assignSusp = await request(app)
      .patch(`/api/v1/tasks/${teamTaskId}/assign`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ assigned_to: suspendedEmpA.id });
    expect(assignSusp.status).toBe(400);

    const assignCrossUser = await request(app)
      .patch(`/api/v1/tasks/${teamTaskId}/assign`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ assigned_to: adminB.user.id });
    expect(assignCrossUser.status).toBe(404);

    const assignInactiveTeam = await request(app)
      .post(`/api/v1/tasks/${teamTaskId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamInactiveId });
    expect(assignInactiveTeam.status).toBe(400);

    const assignCrossTeam = await request(app)
      .post(`/api/v1/tasks/${teamTaskId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamBId });
    expect(assignCrossTeam.status).toBe(404);

    const assignDupTeam = await request(app)
      .post(`/api/v1/tasks/${teamTaskId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamEngId });
    expect(assignDupTeam.status).toBe(409);

    const assignBoth = await request(app)
      .patch(`/api/v1/tasks/${teamTaskId}/assign`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ assigned_to: engDevA.user.id });
    expect(assignBoth.status).toBe(200);
    expect(assignBoth.body.data.assigned_to).toBe(engDevA.user.id);
    expect(assignBoth.body.data.teams.map((t) => t.id)).toEqual([teamEngId]);

    const reassignInd = await request(app)
      .patch(`/api/v1/tasks/${teamTaskId}/assign`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ assigned_to: otherTeamDevA.user.id });
    expect(reassignInd.status).toBe(200);
    expect(reassignInd.body.data.assigned_to).toBe(otherTeamDevA.user.id);

    const removeInd = await request(app)
      .patch(`/api/v1/tasks/${teamTaskId}/assign`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ assigned_to: null });
    expect(removeInd.status).toBe(200);
    expect(removeInd.body.data.assigned_to).toBeNull();
    expect(removeInd.body.data.teams.map((t) => t.id)).toEqual([teamEngId]);

    const addDesignTeam = await request(app)
      .post(`/api/v1/tasks/${teamTaskId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamDesignId });
    expect(addDesignTeam.status).toBe(201);
    expect(addDesignTeam.body.data.map((t) => t.id).sort()).toEqual(
      [teamEngId, teamDesignId].sort()
    );

    const removeDesignTeam = await request(app)
      .delete(`/api/v1/tasks/${teamTaskId}/teams/${teamDesignId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(removeDesignTeam.status).toBe(200);
    expect(removeDesignTeam.body.data.map((t) => t.id)).toEqual([teamEngId]);

    const kanbanByTeam = await request(app)
      .get(`/api/v1/kanban/board?team_id=${teamEngId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(kanbanByTeam.status).toBe(200);
    expect(kanbanByTeam.body.data.tasks.map((t) => t.id)).toContain(teamTaskId);
    expect(kanbanByTeam.body.data.tasks.map((t) => t.id)).not.toContain(
      tIndOnly.body.data.id
    );

    const calByTeam = await request(app)
      .get(
        `/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&teamId=${teamEngId}`
      )
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(calByTeam.status).toBe(200);
    expect(calByTeam.body.data.events.map((e) => e.id)).toContain(teamTaskId);

    const actRes = await request(app)
      .get(`/api/v1/clients/${clientAlphaId}/activity`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(actRes.status).toBe(200);
    const actions = actRes.body.data.map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'TASK_ASSIGNED',
        'TASK_REASSIGNED',
        'TASK_UNASSIGNED',
        'TASK_TEAM_ASSIGNED',
        'TASK_TEAM_REMOVED',
      ])
    );
  });

  test('enforces authorization for Team Managers, Reporting Managers, Employees, Client VIEW-only, Revoked Access, and Cross-Agency', async () => {
    const viewOnlyCreate = await request(app)
      .post(`/api/v1/clients/${clientViewOnlyId}/tasks`)
      .set('Authorization', `Bearer ${viewOnlyTeamMgrA.token}`)
      .send({
        title: 'Blocked ViewOnly Task',
        team_ids: [teamEngId],
      });
    expect(viewOnlyCreate.status).toBe(403);

    const plainEmpCreate = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${engDevA.token}`)
      .send({ title: 'Blocked Plain Emp Task' });
    expect(plainEmpCreate.status).toBe(403);

    const reportingMgrCreate = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${reportingMgrEmpA.token}`)
      .send({ title: 'Blocked Reporting Mgr Task', team_ids: [teamEngId] });
    expect(reportingMgrCreate.status).toBe(403);

    const teamMgrCreateManaged = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${teamLeadEmpA.token}`)
      .send({
        title: 'Eng Lead Managed Task',
        team_ids: [teamEngId],
        assigned_to: engDevA.user.id,
        due_date: '2020-02-02',
      });
    expect(teamMgrCreateManaged.status).toBe(201);
    const managedTaskId = teamMgrCreateManaged.body.data.id;

    const mgrAssignUnmanagedTeam = await request(app)
      .post(`/api/v1/tasks/${managedTaskId}/teams`)
      .set('Authorization', `Bearer ${managerWithTeamA.token}`)
      .send({ team_id: teamDesignId });
    expect(mgrAssignUnmanagedTeam.status).toBe(403);

    const teamMgrCreateUnmanaged = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${teamLeadEmpA.token}`)
      .send({
        title: 'Blocked Unmanaged Team Task',
        team_ids: [teamDesignId],
      });
    expect(teamMgrCreateUnmanaged.status).toBe(403);

    const reportingMgrReassign = await request(app)
      .patch(`/api/v1/tasks/${managedTaskId}/assign`)
      .set('Authorization', `Bearer ${reportingMgrEmpA.token}`)
      .send({ assigned_to: null });
    expect(reportingMgrReassign.status).toBe(403);

    const plainEmpReassign = await request(app)
      .patch(`/api/v1/tasks/${managedTaskId}/assign`)
      .set('Authorization', `Bearer ${engDevA.token}`)
      .send({ assigned_to: null });
    expect(plainEmpReassign.status).toBe(403);

    const viewerReassign = await request(app)
      .patch(`/api/v1/tasks/${managedTaskId}/assign`)
      .set('Authorization', `Bearer ${viewerA.token}`)
      .send({ assigned_to: null });
    expect(viewerReassign.status).toBe(403);

    const teamMgrRemoveInd = await request(app)
      .patch(`/api/v1/tasks/${managedTaskId}/assign`)
      .set('Authorization', `Bearer ${teamLeadEmpA.token}`)
      .send({ assigned_to: null });
    expect(teamMgrRemoveInd.status).toBe(200);

    const engDevCanStillViewTeamTask = await request(app)
      .get(`/api/v1/tasks/${managedTaskId}`)
      .set('Authorization', `Bearer ${engDevA.token}`);
    expect(engDevCanStillViewTeamTask.status).toBe(200);
    expect(engDevCanStillViewTeamTask.body.data.teams.map((t) => t.id)).toEqual([
      teamEngId,
    ]);

    const overdueRes = await request(app)
      .get(`/api/v1/tasks/overdue?team_id=${teamEngId}`)
      .set('Authorization', `Bearer ${engDevA.token}`);
    expect(overdueRes.status).toBe(200);
    expect(overdueRes.body.data.map((t) => t.id)).toContain(managedTaskId);

    const revokeTask = await request(app)
      .post(`/api/v1/clients/${clientRevokeId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ title: 'Revoke Scope Task', team_ids: [teamEngId] });
    expect(revokeTask.status).toBe(201);

    const beforeRevoke = await request(app)
      .get(`/api/v1/tasks/${revokeTask.body.data.id}`)
      .set('Authorization', `Bearer ${revocableEmpA.token}`);
    expect(beforeRevoke.status).toBe(200);

    await request(app)
      .delete(`/api/v1/clients/${clientRevokeId}/access/${revocableEmpA.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const afterRevoke = await request(app)
      .get(`/api/v1/tasks/${revokeTask.body.data.id}`)
      .set('Authorization', `Bearer ${revocableEmpA.token}`);
    expect(afterRevoke.status).toBe(403);

    const crossTask = await request(app)
      .get(`/api/v1/tasks/${taskBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossTask.status).toBe(404);
  });

  test('computes team and individual workloads accurately with role scoping', async () => {
    const adminTeamWorkload = await request(app)
      .get('/api/v1/workload/teams')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(adminTeamWorkload.status).toBe(200);
    const engRow = adminTeamWorkload.body.data.find(
      (r) => r.team_id === teamEngId
    );
    expect(engRow).toBeDefined();
    expect(engRow.total).toBeGreaterThanOrEqual(2);
    expect(engRow.active_member_count).toBeGreaterThanOrEqual(2);

    const indWorkload = await request(app)
      .get(`/api/v1/workload/individuals?team_id=${teamEngId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(indWorkload.status).toBe(200);
    expect(
      indWorkload.body.data.some((m) => m.user_id === engDevA.user.id)
    ).toBe(true);

    const empBlockedDesignWorkload = await request(app)
      .get(`/api/v1/workload/teams?team_id=${teamDesignId}`)
      .set('Authorization', `Bearer ${engDevA.token}`);
    expect(empBlockedDesignWorkload.status).toBe(403);

    const empOwnIndWorkload = await request(app)
      .get(`/api/v1/workload/individuals?user_id=${otherTeamDevA.user.id}`)
      .set('Authorization', `Bearer ${engDevA.token}`);
    expect(empOwnIndWorkload.status).toBe(403);

    const leadTeamMembersWorkload = await request(app)
      .get(`/api/v1/workload/individuals?team_id=${teamEngId}`)
      .set('Authorization', `Bearer ${teamLeadEmpA.token}`);
    expect(leadTeamMembersWorkload.status).toBe(200);
  });
});
