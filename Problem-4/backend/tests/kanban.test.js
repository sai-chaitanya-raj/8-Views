import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginAs = async (email) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: PASSWORD,
  });
  return {
    token: res.body.data.accessToken,
    user: res.body.data.user,
  };
};

describe('Kanban Board API, Priority, Concurrency & RBAC', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let managerA;
  let empA1;
  let empA2;
  let viewerA;
  let unverifiedUser;
  let suspendedUser;
  let adminB;
  let clientA1Id;
  let clientA2Id;
  let archivedClientId;
  let clientBId;
  let emp1TodoId;
  let emp1PrereqId;
  let emp2InProgressId;
  let unassignedDoneId;
  let archivedTaskId;
  let taskBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Kanban_Test_Agency_A__',
      name: 'Kanban Admin A',
      email: 'k-admin-a@kanban.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Kanban_Test_Agency_B__',
      name: 'Kanban Admin B',
      email: 'k-admin-b@kanban.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAs('k-admin-a@kanban.test');
    adminB = await loginAs('k-admin-b@kanban.test');

    const createMember = async (name, email, role) =>
      request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });

    await createMember('Manager A', 'k-mgr-a@kanban.test', 'MANAGER');
    await createMember('Employee A1', 'k-emp1-a@kanban.test', 'EMPLOYEE');
    await createMember('Employee A2', 'k-emp2-a@kanban.test', 'EMPLOYEE');
    await createMember('Viewer A', 'k-view-a@kanban.test', 'VIEWER');
    await createMember('Unverified Emp', 'k-unv-a@kanban.test', 'EMPLOYEE');
    const suspCreated = await createMember(
      'Suspended Emp',
      'k-susp-a@kanban.test',
      'EMPLOYEE'
    );

    await prisma.users.updateMany({
      where: {
        agency_id: agencyAId,
        email: { not: 'k-unv-a@kanban.test' },
      },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    managerA = await loginAs('k-mgr-a@kanban.test');
    empA1 = await loginAs('k-emp1-a@kanban.test');
    empA2 = await loginAs('k-emp2-a@kanban.test');
    viewerA = await loginAs('k-view-a@kanban.test');
    unverifiedUser = await loginAs('k-unv-a@kanban.test');
    suspendedUser = await loginAs('k-susp-a@kanban.test');

    await request(app)
      .patch(`/api/v1/auth/users/${suspCreated.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    const c1 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Kanban Client One' });
    clientA1Id = c1.body.data.id;

    const c2 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Kanban Client Two' });
    clientA2Id = c2.body.data.id;

    const cArch = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Kanban Archived Client' });
    archivedClientId = cArch.body.data.id;

    const tArch = await request(app)
      .post(`/api/v1/clients/${archivedClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ title: 'Archived Client Hidden Task', priority: 'high' });
    archivedTaskId = tArch.body.data.id;

    await request(app)
      .patch(`/api/v1/clients/${archivedClientId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Client' });
    clientBId = cB.body.data.id;

    const tPrereq = await request(app)
      .post(`/api/v1/clients/${clientA1Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Alpha Setup Prereq',
        priority: 'high',
        assigned_to: empA1.user.id,
        due_date: '2026-12-25',
      });
    emp1PrereqId = tPrereq.body.data.id;

    const tEmp1 = await request(app)
      .post(`/api/v1/clients/${clientA1Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Alpha Feature Build',
        priority: 'high',
        assigned_to: empA1.user.id,
        due_date: '2020-01-01',
      });
    emp1TodoId = tEmp1.body.data.id;

    await request(app)
      .post(`/api/v1/tasks/${emp1TodoId}/dependencies`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ depends_on_task_id: emp1PrereqId });

    const tEmp2 = await request(app)
      .post(`/api/v1/clients/${clientA2Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Beta Database Indexing',
        priority: 'medium',
        assigned_to: empA2.user.id,
        status: 'in_progress',
      });
    emp2InProgressId = tEmp2.body.data.id;

    const tUnassigned = await request(app)
      .post(`/api/v1/clients/${clientA2Id}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Low Priority Cleanup',
        priority: 'low',
        status: 'done',
      });
    unassignedDoneId = tUnassigned.body.data.id;

    const tB = await request(app)
      .post(`/api/v1/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        title: 'Agency B Secret Task',
        priority: 'high',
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

  test('retrieves agency-scoped board for Admin, Manager, Viewer via /api/v1 and /api', async () => {
    for (const actor of [adminA, managerA, viewerA]) {
      const res = await request(app)
        .get('/api/v1/kanban/board')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(res.status).toBe(200);
      const ids = res.body.data.tasks.map((t) => t.id);
      expect(ids).toEqual(
        expect.arrayContaining([
          emp1PrereqId,
          emp1TodoId,
          emp2InProgressId,
          unassignedDoneId,
        ])
      );
      expect(ids).not.toContain(archivedTaskId);
      expect(ids).not.toContain(taskBId);

      for (const t of res.body.data.tasks) {
        expect(t.password_hash).toBeUndefined();
        expect(t.assignee?.email).toBeUndefined();
      }
    }

    const unprefixed = await request(app)
      .get('/api/kanban/board')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(unprefixed.status).toBe(200);
    expect(unprefixed.body.data.tasks.length).toBe(4);
    expect(
      unprefixed.body.data.filterOptions.clients.some(
        (c) => c.id === archivedClientId
      )
    ).toBe(false);
  });

  test('scopes Employee Kanban board strictly to own tasks and ignores unauthorized query filters', async () => {
    const res = await request(app)
      .get(`/api/v1/kanban/board?assigned_to=${empA2.user.id}&client_id=${clientA1Id}`)
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.permissions.canFilterByAssignee).toBe(false);
    expect(res.body.data.tasks.map((t) => t.id).sort()).toEqual(
      [emp1PrereqId, emp1TodoId].sort()
    );
    expect(res.body.data.filterOptions.clients.map((c) => c.id)).toEqual([
      clientA1Id,
    ]);
  });

  test('supports search, priority, assignee, client, and combined query filters', async () => {
    const byPriority = await request(app)
      .get('/api/v1/kanban/board?priority=high')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(byPriority.status).toBe(200);
    expect(byPriority.body.data.tasks.every((t) => t.priority === 'high')).toBe(
      true
    );

    const byUnassigned = await request(app)
      .get('/api/v1/kanban/board?assigned_to=unassigned')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(byUnassigned.body.data.tasks.map((t) => t.id)).toEqual([
      unassignedDoneId,
    ]);

    const combined = await request(app)
      .get(
        `/api/v1/kanban/board?search=Alpha&priority=high&client_id=${clientA1Id}`
      )
      .set('Authorization', `Bearer ${managerA.token}`);
    expect(combined.body.data.tasks.length).toBe(2);

    const crossAgencyFilter = await request(app)
      .get(`/api/v1/kanban/board?client_id=${clientBId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyFilter.status).toBe(200);
    expect(crossAgencyFilter.body.data.tasks).toEqual([]);
  });

  test('enforces RBAC, dependency prerequisites, concurrency header, and field whitelisting on status updates', async () => {
    const blockedByPrereq = await request(app)
      .patch(`/api/v1/tasks/${emp1TodoId}/status`)
      .set('Authorization', `Bearer ${empA1.token}`)
      .send({ status: 'in_progress' });
    expect(blockedByPrereq.status).toBe(400);

    const empDonePrereq = await request(app)
      .patch(`/api/v1/tasks/${emp1PrereqId}/status`)
      .set('Authorization', `Bearer ${empA1.token}`)
      .send({ status: 'done' });
    expect(empDonePrereq.status).toBe(200);

    const staleTimestamp = '2020-01-01T00:00:00.000Z';
    const staleConflict = await request(app)
      .patch(`/api/v1/tasks/${emp1PrereqId}/status`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .set('X-Expected-Updated-At', staleTimestamp)
      .send({ status: 'in_progress' });
    expect(staleConflict.status).toBe(409);

    const currentUpdatedAt = empDonePrereq.body.data.updated_at;
    const validConcurrent = await request(app)
      .patch(`/api/v1/tasks/${emp1TodoId}/status`)
      .set('Authorization', `Bearer ${empA1.token}`)
      .send({ status: 'in_progress' });
    expect(validConcurrent.status).toBe(200);
    expect(currentUpdatedAt).toBeTruthy();

    const persisted = await prisma.tasks.findUnique({
      where: { id: BigInt(emp1TodoId) },
    });
    expect(persisted.status).toBe('in_progress');

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp2InProgressId}/status`)
          .set('Authorization', `Bearer ${empA1.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1TodoId}/status`)
          .set('Authorization', `Bearer ${empA1.token}`)
          .send({ status: 'done', priority: 'low' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1TodoId}`)
          .set('Authorization', `Bearer ${empA1.token}`)
          .send({ status: 'done', title: 'X', assigned_to: empA2.user.id })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1TodoId}/status`)
          .set('Authorization', `Bearer ${viewerA.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${taskBId}/status`)
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(404);
  });

  test('rejects invalid params, bad status/priority, unauthenticated, unverified, and suspended users', async () => {
    expect((await request(app).get('/api/v1/kanban/board')).status).toBe(401);

    expect(
      (
        await request(app)
          .get('/api/v1/kanban/board')
          .set('Authorization', `Bearer ${unverifiedUser.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get('/api/v1/kanban/board')
          .set('Authorization', `Bearer ${suspendedUser.token}`)
      ).status
    ).toBe(401);

    expect(
      (
        await request(app)
          .get('/api/v1/kanban/board?priority=urgent')
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/clients/${clientA1Id}/tasks`)
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ title: 'Bad Priority', priority: 'urgent' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1TodoId}/status`)
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ status: 'archived' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch('/api/v1/tasks/not-a-number/status')
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch('/api/v1/tasks/99999999/status')
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${archivedTaskId}/status`)
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ status: 'done' })
      ).status
    ).toBe(400);
  });
});
