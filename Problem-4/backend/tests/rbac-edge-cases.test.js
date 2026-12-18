import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginAgent = async (email, password = PASSWORD) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password,
  });
  return {
    res,
    token: res.body?.data?.accessToken,
    user: res.body?.data?.user,
    cookies: res.headers['set-cookie'],
  };
};

describe('RBAC Edge Cases, Concurrency, Cross-Agency Isolation & Archival', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let adminA2;
  let managerA;
  let employeeA;
  let employeeA2;
  let viewerA;
  let adminB;
  let employeeB;
  let clientAId;
  let clientA2Id;
  let clientBId;
  let assignedTaskAId;
  let unassignedTaskAId;
  let depTaskAId;
  let clientA2TaskId;
  let overdueTaskAId;
  let taskBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Edge_Agency_A__',
      name: 'Admin A1',
      email: 'admin-a1@edge.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Edge_Agency_B__',
      name: 'Admin B',
      email: 'admin-b@edge.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAgent('admin-a1@edge.test');

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Admin A2',
        email: 'admin-a2@edge.test',
        password: PASSWORD,
        role: 'ADMIN',
      });

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Manager A',
        email: 'manager-a@edge.test',
        password: PASSWORD,
        role: 'MANAGER',
      });

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Employee A1',
        email: 'employee-a1@edge.test',
        password: PASSWORD,
        role: 'EMPLOYEE',
      });

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Employee A2',
        email: 'employee-a2@edge.test',
        password: PASSWORD,
        role: 'EMPLOYEE',
      });

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Viewer A',
        email: 'viewer-a@edge.test',
        password: PASSWORD,
        role: 'VIEWER',
      });

    adminB = await loginAgent('admin-b@edge.test');
    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        name: 'Employee B',
        email: 'employee-b@edge.test',
        password: PASSWORD,
        role: 'EMPLOYEE',
      });

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA2 = await loginAgent('admin-a2@edge.test');
    managerA = await loginAgent('manager-a@edge.test');
    employeeA = await loginAgent('employee-a1@edge.test');
    employeeA2 = await loginAgent('employee-a2@edge.test');
    viewerA = await loginAgent('viewer-a@edge.test');
    employeeB = await loginAgent('employee-b@edge.test');

    const cA = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Edge Client Alpha', status: 'active' });
    clientAId = cA.body.data.id;

    const cA2 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Edge Client Beta', status: 'active' });
    clientA2Id = cA2.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Confidential', status: 'active' });
    clientBId = cB.body.data.id;

    const t1 = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Employee Assigned Task',
        assigned_to: employeeA.user.id,
        due_date: '2026-12-30',
      });
    assignedTaskAId = t1.body.data.id;

    const t2 = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Other Employee Task',
        assigned_to: employeeA2.user.id,
        due_date: '2020-01-01',
      });
    unassignedTaskAId = t2.body.data.id;
    overdueTaskAId = t2.body.data.id;

    const t3 = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Prereq For Assigned Task',
        assigned_to: employeeA.user.id,
      });
    depTaskAId = t3.body.data.id;

    await request(app)
      .post(`/api/v1/tasks/${assignedTaskAId}/dependencies`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ depends_on_task_id: depTaskAId });

    const tA2 = await request(app)
      .post(`/api/v1/clients/${clientA2Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ title: 'Second Client Task' });
    clientA2TaskId = tA2.body.data.id;

    const tB = await request(app)
      .post(`/api/v1/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        title: 'Agency B Overdue Task',
        assigned_to: employeeB.user.id,
        due_date: '2020-01-01',
      });
    taskBId = tB.body.data.id;
  }, 30000);

  afterAll(async () => {
    const ids = [agencyAId, agencyBId].filter(Boolean);
    for (const agencyId of ids) {
      await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
      await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
      await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
      await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: agencyId } });
      await prisma.users.deleteMany({ where: { agency_id: agencyId } });
      await prisma.agencies.delete({ where: { id: agencyId } });
    }
    await prisma.security_events.deleteMany({
      where: { agency_id: { in: ids } },
    });
    await prisma.$disconnect();
  });

  test('Admin last-active-admin protection and concurrent demotion lock', async () => {
    const selfSuspend = await request(app)
      .patch(`/api/v1/auth/users/${adminA.user.id}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });
    expect(selfSuspend.status).toBe(400);

    const [demoteA1, demoteA2] = await Promise.all([
      request(app)
        .patch(`/api/v1/auth/users/${adminA.user.id}/role`)
        .set('Authorization', `Bearer ${adminA2.token}`)
        .send({ role: 'MANAGER' }),
      request(app)
        .patch(`/api/v1/auth/users/${adminA2.user.id}/role`)
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ role: 'MANAGER' }),
    ]);

    const statuses = [demoteA1.status, demoteA2.status].sort((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([400, 403]).toContain(statuses[1]);

    const survivingAdmin = demoteA1.status === 200 ? adminA2 : adminA;
    const demotedAdmin = demoteA1.status === 200 ? adminA : adminA2;

    const suspendLastAdmin = await request(app)
      .patch(`/api/v1/auth/users/${survivingAdmin.user.id}/status`)
      .set('Authorization', `Bearer ${survivingAdmin.token}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendLastAdmin.status).toBe(400);

    await request(app)
      .patch(`/api/v1/auth/users/${demotedAdmin.user.id}/role`)
      .set('Authorization', `Bearer ${survivingAdmin.token}`)
      .send({ role: 'ADMIN' });
  });

  test('Employee strict field whitelisting and task ownership isolation', async () => {
    const ownDeps = await request(app)
      .get(`/api/v1/tasks/${assignedTaskAId}/dependencies`)
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(ownDeps.status).toBe(200);

    const otherDeps = await request(app)
      .get(`/api/v1/tasks/${unassignedTaskAId}/dependencies`)
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(otherDeps.status).toBe(403);

    const disallowedPayloads = [
      { status: 'in_progress', description: 'Disallowed' },
      { status: 'in_progress', title: 'Hijack' },
      { status: 'in_progress', due_date: '2026-12-31' },
      { status: 'in_progress', assigned_to: employeeA2.user.id },
      { status: 'in_progress', priority: 'high' },
      { status: 'in_progress', agency_id: agencyBId.toString() },
    ];

    for (const payload of disallowedPayloads) {
      const patchRes = await request(app)
        .patch(`/api/v1/tasks/${assignedTaskAId}`)
        .set('Authorization', `Bearer ${employeeA.token}`)
        .send(payload);
      expect(patchRes.status).toBe(403);

      const statusRes = await request(app)
        .patch(`/api/v1/tasks/${assignedTaskAId}/status`)
        .set('Authorization', `Bearer ${employeeA.token}`)
        .send(payload);
      expect(statusRes.status).toBe(403);
    }

    const doneDep = await request(app)
      .patch(`/api/v1/tasks/${depTaskAId}`)
      .set('Authorization', `Bearer ${employeeA.token}`)
      .send({ status: 'done' });
    expect(doneDep.status).toBe(200);

    const updateOwnStatus = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskAId}`)
      .set('Authorization', `Bearer ${employeeA.token}`)
      .send({ status: 'done' });
    expect(updateOwnStatus.status).toBe(200);

    const updateCompletedAgain = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskAId}`)
      .set('Authorization', `Bearer ${employeeA.token}`)
      .send({ status: 'in_progress' });
    expect(updateCompletedAgain.status).toBe(200);
  });

  test('Manager and Viewer boundaries across team, clients, tasks, and dependencies', async () => {
    expect(
      (
        await request(app)
          .get('/api/v1/clients/archived')
          .set('Authorization', `Bearer ${managerA.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/clients/${clientAId}/restore`)
          .set('Authorization', `Bearer ${managerA.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/auth/users/${managerA.user.id}/role`)
          .set('Authorization', `Bearer ${managerA.token}`)
          .send({ role: 'ADMIN' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/tasks/${assignedTaskAId}/dependencies`)
          .set('Authorization', `Bearer ${viewerA.token}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .delete(`/api/v1/tasks/${assignedTaskAId}/dependencies/${depTaskAId}`)
          .set('Authorization', `Bearer ${viewerA.token}`)
      ).status
    ).toBe(403);
  });

  test('Cross-agency isolation blocks reads, search/pagination leaks, assignments, and dependencies', async () => {
    const searchLeaked = await request(app)
      .get('/api/v1/clients?search=Confidential&page=1&limit=50')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(searchLeaked.status).toBe(200);
    expect(searchLeaked.body.data).toEqual([]);

    const overdueA = await request(app)
      .get('/api/v1/tasks/overdue')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(overdueA.status).toBe(200);
    expect(overdueA.body.data.some((t) => t.id === taskBId)).toBe(false);

    const crossAssign = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskAId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ assigned_to: employeeB.user.id });
    expect(crossAssign.status).toBe(404);

    const crossClientDep = await request(app)
      .post(`/api/v1/tasks/${assignedTaskAId}/dependencies`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ depends_on_task_id: clientA2TaskId });
    expect(crossClientDep.status).toBe(400);

    const crossAgencyDep = await request(app)
      .post(`/api/v1/tasks/${assignedTaskAId}/dependencies`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ depends_on_task_id: taskBId });
    expect(crossAgencyDep.status).toBe(404);

    const crossAgencyArchived = await request(app)
      .patch(`/api/v1/clients/${clientBId}/restore`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyArchived.status).toBe(404);
  });

  test('Concurrent cycle detection prevents simultaneous opposite dependencies', async () => {
    const tX = await request(app)
      .post(`/api/v1/clients/${clientA2Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ title: 'Race X' });
    const tY = await request(app)
      .post(`/api/v1/clients/${clientA2Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ title: 'Race Y' });

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/tasks/${tX.body.data.id}/dependencies`)
        .set('Authorization', `Bearer ${managerA.token}`)
        .send({ depends_on_task_id: tY.body.data.id }),
      request(app)
        .post(`/api/v1/tasks/${tY.body.data.id}/dependencies`)
        .set('Authorization', `Bearer ${managerA.token}`)
        .send({ depends_on_task_id: tX.body.data.id }),
    ]);

    expect([res1.status, res2.status].sort()).toEqual([201, 400]);
  });

  test('Suspension and role changes take effect immediately on active access tokens', async () => {
    await request(app)
      .patch(`/api/v1/auth/users/${employeeA2.user.id}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    const suspendedCall = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA2.token}`);
    expect(suspendedCall.status).toBe(401);

    const suspendedRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', employeeA2.cookies);
    expect(suspendedRefresh.status).toBe(401);

    const suspendedAssign = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskAId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ assigned_to: employeeA2.user.id });
    expect(suspendedAssign.status).toBe(400);

    await request(app)
      .patch(`/api/v1/auth/users/${employeeA2.user.id}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'ACTIVE' });
    const reactivatedLogin = await loginAgent('employee-a2@edge.test');
    expect(reactivatedLogin.res.status).toBe(200);

    await request(app)
      .patch(`/api/v1/auth/users/${employeeA2.user.id}/role`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ role: 'MANAGER' });

    const promotedCreate = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${reactivatedLogin.token}`)
      .send({ name: 'Created Right After Promotion' });
    expect(promotedCreate.status).toBe(201);

    await request(app)
      .patch(`/api/v1/auth/users/${employeeA2.user.id}/role`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ role: 'VIEWER' });

    const demotedCreate = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${reactivatedLogin.token}`)
      .send({ name: 'Blocked Right After Demotion' });
    expect(demotedCreate.status).toBe(403);
  });

  test('Client archive and Admin restore preserve task history and enforce permissions', async () => {
    const archiveRes = await request(app)
      .patch(`/api/v1/clients/${clientAId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archiveRes.status).toBe(200);

    const doubleArchive = await request(app)
      .patch(`/api/v1/clients/${clientAId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(doubleArchive.status).toBe(400);

    const editArchivedClient = await request(app)
      .patch(`/api/v1/clients/${clientAId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Should Fail' });
    expect(editArchivedClient.status).toBe(400);

    const editArchivedClientTask = await request(app)
      .patch(`/api/v1/tasks/${overdueTaskAId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ title: 'Should Fail' });
    expect(editArchivedClientTask.status).toBe(400);

    const overdueDuringArchive = await request(app)
      .get('/api/v1/tasks/overdue')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(overdueDuringArchive.body.data.some((t) => t.id === overdueTaskAId)).toBe(false);

    const archivedList = await request(app)
      .get('/api/v1/clients/archived')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archivedList.status).toBe(200);
    expect(archivedList.body.data.some((c) => c.id === clientAId)).toBe(true);

    const restoreRes = await request(app)
      .patch(`/api/v1/clients/${clientAId}/restore`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.archived_at).toBeNull();

    const doubleRestore = await request(app)
      .patch(`/api/v1/clients/${clientAId}/restore`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(doubleRestore.status).toBe(400);

    const overdueAfterRestore = await request(app)
      .get('/api/v1/tasks/overdue')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(overdueAfterRestore.body.data.some((t) => t.id === overdueTaskAId)).toBe(true);
  });

  test('Employee client scoping shows only assigned clients and blocks unassigned/reassigned clients', async () => {
    const empClientsInitial = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(empClientsInitial.status).toBe(200);
    expect(empClientsInitial.body.pagination.total).toBe(1);
    expect(empClientsInitial.body.data.map((c) => c.id)).toEqual([clientAId]);
    expect(empClientsInitial.body.data[0].assigned_task_count).toBe(2);

    const empSearchOther = await request(app)
      .get('/api/v1/clients?search=Beta')
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(empSearchOther.status).toBe(200);
    expect(empSearchOther.body.data).toEqual([]);

    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${clientAId}`)
          .set('Authorization', `Bearer ${employeeA.token}`)
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${clientA2Id}`)
          .set('Authorization', `Bearer ${employeeA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${clientA2Id}/tasks`)
          .set('Authorization', `Bearer ${employeeA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${clientBId}`)
          .set('Authorization', `Bearer ${employeeA.token}`)
      ).status
    ).toBe(404);

    const viewerClients = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(viewerClients.status).toBe(200);
    expect(viewerClients.body.data.map((c) => c.id)).toEqual(
      expect.arrayContaining([clientAId, clientA2Id])
    );

    await request(app)
      .patch(`/api/v1/tasks/${clientA2TaskId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ assigned_to: employeeA.user.id });

    const empAfterAssign = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(empAfterAssign.body.pagination.total).toBe(2);
    expect(empAfterAssign.body.data.map((c) => c.id)).toEqual(
      expect.arrayContaining([clientAId, clientA2Id])
    );

    await request(app)
      .patch(`/api/v1/tasks/${clientA2TaskId}/status`)
      .set('Authorization', `Bearer ${employeeA.token}`)
      .send({ status: 'done' });

    const empAfterDone = await request(app)
      .get(`/api/v1/clients/${clientA2Id}`)
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(empAfterDone.status).toBe(200);

    await request(app)
      .patch(`/api/v1/tasks/${clientA2TaskId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ assigned_to: null });

    const empAfterUnassign = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${employeeA.token}`);
    expect(empAfterUnassign.body.pagination.total).toBe(1);
    expect(empAfterUnassign.body.data.map((c) => c.id)).toEqual([clientAId]);

    expect(
      (
        await request(app)
          .get(`/api/v1/clients/${clientA2Id}`)
          .set('Authorization', `Bearer ${employeeA.token}`)
      ).status
    ).toBe(403);
  });
});
