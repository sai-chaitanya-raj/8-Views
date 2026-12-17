import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('Module 2: Agency-Scoped Role-Based Access Control (RBAC)', () => {
  let agencyAId;
  let agencyBId;
  let adminToken;
  let managerToken;
  let employeeToken;
  let viewerToken;
  let adminId;
  let managerId;
  let employeeId;
  let viewerId;
  let userBId;
  let clientId;
  let assignedTaskId;
  let unassignedTaskId;
  const password = 'Password123!';

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__RBAC_Agency_A__',
      name: 'Admin User',
      email: 'rbac-admin@example.com',
      password,
      role: 'VIEWER',
    });
    adminToken = regA.body.data.accessToken;
    agencyAId = BigInt(regA.body.data.user.agency_id);
    adminId = regA.body.data.user.id;
    expect(regA.body.data.user.role).toBe('ADMIN');
    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__RBAC_Agency_B__',
      name: 'Agency B Admin',
      email: 'rbac-b@example.com',
      password,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);
    userBId = regB.body.data.user.id;

    const createUser = async (name, email, role) => {
      const res = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name, email, password, role });
      expect(res.status).toBe(201);
      await prisma.users.update({
        where: { id: BigInt(res.body.data.id) },
        data: { email_verified: true, email_verified_at: new Date() },
      });
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email,
        password,
      });
      return { id: res.body.data.id, token: loginRes.body.data.accessToken };
    };

    const mgr = await createUser('Manager', 'rbac-manager@example.com', 'MANAGER');
    const emp = await createUser('Employee', 'rbac-employee@example.com', 'EMPLOYEE');
    const vwr = await createUser('Viewer', 'rbac-viewer@example.com', 'VIEWER');
    managerId = mgr.id;
    managerToken = mgr.token;
    employeeId = emp.id;
    employeeToken = emp.token;
    viewerId = vwr.id;
    viewerToken = vwr.token;

    const clientRes = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'RBAC Client' });
    clientId = clientRes.body.data.id;

    const t1 = await request(app)
      .post(`/api/v1/clients/${clientId}/tasks`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Employee Task', assigned_to: employeeId, due_date: '2020-01-01' });
    assignedTaskId = t1.body.data.id;

    const t2 = await request(app)
      .post(`/api/v1/clients/${clientId}/tasks`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Manager Task', assigned_to: managerId, due_date: '2020-01-01' });
    unassignedTaskId = t2.body.data.id;
  });

  afterAll(async () => {
    for (const agencyId of [agencyAId, agencyBId]) {
      if (agencyId) {
        await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
        await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
        await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
        await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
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

  test('VIEWER has read-only access and is blocked with 403 on all write operations', async () => {
    expect(
      (await request(app).get('/api/v1/clients').set('Authorization', `Bearer ${viewerToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get(`/api/v1/clients/${clientId}/tasks`).set('Authorization', `Bearer ${viewerToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/tasks/overdue').set('Authorization', `Bearer ${viewerToken}`)).status
    ).toBe(200);

    expect(
      (await request(app).post('/api/v1/clients').set('Authorization', `Bearer ${viewerToken}`).send({ name: 'X' })).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/clients/${clientId}`).set('Authorization', `Bearer ${viewerToken}`).send({ name: 'X' })).status
    ).toBe(403);
    expect(
      (await request(app).post(`/api/v1/clients/${clientId}/tasks`).set('Authorization', `Bearer ${viewerToken}`).send({ title: 'X' })).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/tasks/${assignedTaskId}/status`).set('Authorization', `Bearer ${viewerToken}`).send({ status: 'in_progress' })).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/auth/users').set('Authorization', `Bearer ${viewerToken}`)).status
    ).toBe(403);
  });

  test('EMPLOYEE can view/update only assigned tasks & permitted fields, and cannot perform admin/manager ops', async () => {
    const tasksList = await request(app)
      .get(`/api/v1/clients/${clientId}/tasks`)
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(tasksList.status).toBe(200);
    expect(tasksList.body.data.map((t) => t.id)).toEqual([assignedTaskId]);

    const overdueList = await request(app)
      .get('/api/v1/tasks/overdue')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(overdueList.status).toBe(200);
    expect(overdueList.body.data.map((t) => t.id)).toEqual([assignedTaskId]);

    const updateOwn = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskId}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ status: 'in_progress' });
    expect(updateOwn.status).toBe(200);
    expect(updateOwn.body.data.status).toBe('in_progress');

    const updateDescription = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskId}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ status: 'in_progress', description: 'Started work' });
    expect(updateDescription.status).toBe(403);

    const updateRestrictedField = await request(app)
      .patch(`/api/v1/tasks/${assignedTaskId}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ title: 'Hijacked Title' });
    expect(updateRestrictedField.status).toBe(403);

    const updateOtherTask = await request(app)
      .patch(`/api/v1/tasks/${unassignedTaskId}/status`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ status: 'done' });
    expect(updateOtherTask.status).toBe(403);

    expect(
      (await request(app).post('/api/v1/clients').set('Authorization', `Bearer ${employeeToken}`).send({ name: 'Nope' })).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/clients/${clientId}/archive`).set('Authorization', `Bearer ${employeeToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/auth/users').set('Authorization', `Bearer ${employeeToken}`).send({
        name: 'Rogue', email: 'rogue@example.com', password, role: 'ADMIN',
      })).status
    ).toBe(403);
  });

  test('MANAGER can manage clients/tasks/assignments/deps/overdue, but cannot archive clients or manage agency users', async () => {
    const newClient = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ name: 'Manager Client' });
    expect(newClient.status).toBe(201);

    const newTask = await request(app)
      .post(`/api/v1/clients/${newClient.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ title: 'Assigned by Manager', assigned_to: employeeId });
    expect(newTask.status).toBe(201);
    expect(newTask.body.data.assigned_to).toBe(employeeId);

    const usersRes = await request(app)
      .get('/api/v1/auth/users')
      .set('Authorization', `Bearer ${managerToken}`);
    expect(usersRes.status).toBe(200);

    expect(
      (await request(app).patch(`/api/v1/clients/${newClient.body.data.id}/archive`).set('Authorization', `Bearer ${managerToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/auth/users/${employeeId}/role`).set('Authorization', `Bearer ${managerToken}`).send({ role: 'ADMIN' })).status
    ).toBe(403);
  });

  test('prevents cross-agency user management, cross-agency assignment, and payload agency/role tampering', async () => {
    const crossRole = await request(app)
      .patch(`/api/v1/auth/users/${userBId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'VIEWER' });
    expect(crossRole.status).toBe(404);

    const crossAssign = await request(app)
      .post(`/api/v1/clients/${clientId}/tasks`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Cross Agency Assign', assigned_to: userBId });
    expect(crossAssign.status).toBe(404);

    const clientWithForeignAgency = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Payload Isolation Test', agencyId: agencyBId.toString(), agency_id: agencyBId.toString() });
    expect(clientWithForeignAgency.status).toBe(201);
    expect(clientWithForeignAgency.body.data.agency_id).toBe(agencyAId.toString());
  });

  test('ADMIN can update roles and suspend memberships, immediately blocking active tokens and logins', async () => {
    const roleUpdate = await request(app)
      .patch(`/api/v1/auth/users/${viewerId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'MANAGER' });
    expect(roleUpdate.status).toBe(200);
    expect(roleUpdate.body.data.role).toBe('MANAGER');

    const nowAllowed = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Promoted Viewer Client' });
    expect(nowAllowed.status).toBe(201);

    const suspendRes = await request(app)
      .patch(`/api/v1/auth/users/${viewerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.membership_status).toBe('SUSPENDED');

    const blockedAfterSuspend = await request(app)
      .get('/api/v1/clients')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect([401, 403]).toContain(blockedAfterSuspend.status);

    const loginWhileSuspended = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rbac-viewer@example.com', password });
    expect(loginWhileSuspended.status).toBe(403);

    const selfSuspend = await request(app)
      .patch(`/api/v1/auth/users/${adminId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED' });
    expect(selfSuspend.status).toBe(400);

    const reactivateRes = await request(app)
      .patch(`/api/v1/auth/users/${viewerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactivateRes.status).toBe(200);

    const loginAfterReactivate = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rbac-viewer@example.com', password });
    expect(loginAfterReactivate.status).toBe(200);
  });
});
