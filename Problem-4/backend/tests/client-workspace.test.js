import { describe, test, expect, beforeAll, afterAll, jest } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

jest.setTimeout(25000);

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

describe('Client Workspace: Notes API, RBAC, Concurrency & Archival', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let managerA;
  let empAssignedA;
  let empUnassignedA;
  let viewerA;
  let adminB;
  let clientAId;
  let archivedCandidateId;
  let clientBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Workspace_Agency_A__',
      name: 'WS Admin A',
      email: 'ws-admin-a@ws.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Workspace_Agency_B__',
      name: 'WS Admin B',
      email: 'ws-admin-b@ws.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAs('ws-admin-a@ws.test');
    adminB = await loginAs('ws-admin-b@ws.test');

    const createMember = (name, email, role) =>
      request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });

    await createMember('WS Manager A', 'ws-mgr-a@ws.test', 'MANAGER');
    await createMember('WS Emp Assigned', 'ws-emp1-a@ws.test', 'EMPLOYEE');
    await createMember('WS Emp Unassigned', 'ws-emp2-a@ws.test', 'EMPLOYEE');
    await createMember('WS Viewer A', 'ws-view-a@ws.test', 'VIEWER');

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    managerA = await loginAs('ws-mgr-a@ws.test');
    empAssignedA = await loginAs('ws-emp1-a@ws.test');
    empUnassignedA = await loginAs('ws-emp2-a@ws.test');
    viewerA = await loginAs('ws-view-a@ws.test');

    const cA = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Workspace Client Alpha',
        email: 'alpha@client.test',
        phone: '9876543210',
        status: 'active',
      });
    clientAId = cA.body.data.id;

    const cArch = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Archive Test Client',
        status: 'active',
      });
    archivedCandidateId = cArch.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        name: 'Workspace Client Beta',
        status: 'active',
      });
    clientBId = cB.body.data.id;

    await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Assigned Kickoff Task',
        assigned_to: empAssignedA.user.id,
        priority: 'high',
        due_date: '2099-12-30',
      });
  });

  afterAll(async () => {
    const agencies = [agencyAId, agencyBId].filter(Boolean);
    if (agencies.length > 0) {
      await prisma.client_notes.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.task_dependencies.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.tasks.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.clients.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.email_verification_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.password_reset_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.sessions.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.users.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.security_events.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agencies.deleteMany({ where: { id: { in: agencies } } });
    }
    await prisma.$disconnect();
  });

  test('supports creating, sorting, paginating, viewing, editing, and deleting notes with RBAC & concurrency checks', async () => {
    const empCreate = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${empAssignedA.token}`)
      .send({ content: 'Client prefers email updates on Fridays.' });

    expect(empCreate.status).toBe(201);
    expect(empCreate.body.data.content).toBe('Client prefers email updates on Fridays.');
    expect(empCreate.body.data.author.id).toBe(empAssignedA.user.id);
    const empNoteId = empCreate.body.data.id;
    const empUpdatedAt = empCreate.body.data.updated_at;

    await new Promise((r) => setTimeout(r, 20));

    const mgrCreate = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ content: 'Approved Phase 2 wireframes.' });

    expect(mgrCreate.status).toBe(201);
    const mgrNoteId = mgrCreate.body.data.id;

    const newestList = await request(app)
      .get(`/api/v1/clients/${clientAId}/notes?sort=newest&page=1&limit=1`)
      .set('Authorization', `Bearer ${viewerA.token}`);

    expect(newestList.status).toBe(200);
    expect(newestList.body.pagination.total).toBe(2);
    expect(newestList.body.pagination.hasNext).toBe(true);
    expect(newestList.body.data[0].id).toBe(mgrNoteId);

    const oldestList = await request(app)
      .get(`/api/v1/clients/${clientAId}/notes?sort=oldest&page=1&limit=10`)
      .set('Authorization', `Bearer ${viewerA.token}`);

    expect(oldestList.status).toBe(200);
    expect(oldestList.body.data[0].id).toBe(empNoteId);

    const single = await request(app)
      .get(`/api/v1/clients/${clientAId}/notes/${empNoteId}`)
      .set('Authorization', `Bearer ${empAssignedA.token}`);
    expect(single.status).toBe(200);
    expect(single.body.data.id).toBe(empNoteId);

    const empOwnEdit = await request(app)
      .patch(`/api/v1/clients/${clientAId}/notes/${empNoteId}`)
      .set('Authorization', `Bearer ${empAssignedA.token}`)
      .set('X-Expected-Updated-At', empUpdatedAt)
      .send({ content: 'Client prefers weekly Friday digest emails.' });

    expect(empOwnEdit.status).toBe(200);
    expect(empOwnEdit.body.data.content).toBe(
      'Client prefers weekly Friday digest emails.'
    );

    const staleEdit = await request(app)
      .patch(`/api/v1/clients/${clientAId}/notes/${empNoteId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .set('X-Expected-Updated-At', empUpdatedAt)
      .send({ content: 'Stale overwrite attempt' });
    expect(staleEdit.status).toBe(409);

    const empEditMgrNote = await request(app)
      .patch(`/api/v1/clients/${clientAId}/notes/${mgrNoteId}`)
      .set('Authorization', `Bearer ${empAssignedA.token}`)
      .send({ content: 'Hijacked manager note' });
    expect(empEditMgrNote.status).toBe(403);

    const empDeleteMgrNote = await request(app)
      .delete(`/api/v1/clients/${clientAId}/notes/${mgrNoteId}`)
      .set('Authorization', `Bearer ${empAssignedA.token}`);
    expect(empDeleteMgrNote.status).toBe(403);

    const empDeleteOwn = await request(app)
      .delete(`/api/v1/clients/${clientAId}/notes/${empNoteId}`)
      .set('Authorization', `Bearer ${empAssignedA.token}`);
    expect(empDeleteOwn.status).toBe(200);
  });

  test('rejects invalid inputs, unauthorized/viewer mutations, unassigned employees, and cross-agency note access', async () => {
    const emptyNote = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: '   \n\t  ' });
    expect(emptyNote.status).toBe(400);

    const extraFieldNote = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        content: 'Legit note text',
        created_at: '2020-01-01T00:00:00.000Z',
      });
    expect(extraFieldNote.status).toBe(400);

    const badClientId = await request(app)
      .get('/api/v1/clients/not-a-number/notes')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(badClientId.status).toBe(400);

    const unassignedRead = await request(app)
      .get(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${empUnassignedA.token}`);
    expect(unassignedRead.status).toBe(403);

    const viewerCreate = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${viewerA.token}`)
      .send({ content: 'Viewer cannot create' });
    expect(viewerCreate.status).toBe(403);

    const crossAgencyRead = await request(app)
      .get(`/api/v1/clients/${clientBId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgencyRead.status).toBe(404);

    const crossAgencyCreate = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ content: 'Cross agency injection' });
    expect(crossAgencyCreate.status).toBe(404);
  });

  test('blocks mutating notes on archived clients while preserving notes in database', async () => {
    const noteRes = await request(app)
      .post(`/api/v1/clients/${archivedCandidateId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: 'Preserved archival note' });
    expect(noteRes.status).toBe(201);
    const noteId = noteRes.body.data.id;

    const archRes = await request(app)
      .patch(`/api/v1/clients/${archivedCandidateId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(archRes.status).toBe(200);

    const afterCreate = await request(app)
      .post(`/api/v1/clients/${archivedCandidateId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: 'Blocked post-archive' });
    expect(afterCreate.status).toBe(400);

    const afterEdit = await request(app)
      .patch(`/api/v1/clients/${archivedCandidateId}/notes/${noteId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: 'Blocked edit' });
    expect(afterEdit.status).toBe(400);

    const afterDelete = await request(app)
      .delete(`/api/v1/clients/${archivedCandidateId}/notes/${noteId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(afterDelete.status).toBe(400);

    const stored = await prisma.client_notes.findFirst({
      where: { id: BigInt(noteId), agency_id: agencyAId },
    });
    expect(stored).not.toBeNull();
    expect(stored.content).toBe('Preserved archival note');
  });
});

describe('Client Workspace: Activity Timeline Recording, Transactions & Filtering', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let managerA;
  let emp1A;
  let emp2A;
  let viewerA;
  let adminB;
  let clientAId;
  let clientBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Activity_Agency_A__',
      name: 'Act Admin A',
      email: 'act-admin-a@ws.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Activity_Agency_B__',
      name: 'Act Admin B',
      email: 'act-admin-b@ws.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAs('act-admin-a@ws.test');
    adminB = await loginAs('act-admin-b@ws.test');

    const createMember = (name, email, role) =>
      request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });

    await createMember('Act Manager A', 'act-mgr-a@ws.test', 'MANAGER');
    await createMember('Act Emp One', 'act-emp1-a@ws.test', 'EMPLOYEE');
    await createMember('Act Emp Two', 'act-emp2-a@ws.test', 'EMPLOYEE');
    await createMember('Act Viewer A', 'act-view-a@ws.test', 'VIEWER');

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    managerA = await loginAs('act-mgr-a@ws.test');
    emp1A = await loginAs('act-emp1-a@ws.test');
    emp2A = await loginAs('act-emp2-a@ws.test');
    viewerA = await loginAs('act-view-a@ws.test');

    const cA = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Timeline Corp', status: 'active' });
    clientAId = cA.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Beta Corp', status: 'active' });
    clientBId = cB.body.data.id;
  });

  afterAll(async () => {
    const agencies = [agencyAId, agencyBId].filter(Boolean);
    if (agencies.length > 0) {
      await prisma.activity_logs.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.client_notes.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.task_dependencies.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.tasks.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.clients.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.email_verification_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.password_reset_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.sessions.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.users.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.security_events.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agencies.deleteMany({ where: { id: { in: agencies } } });
    }
    await prisma.$disconnect();
  });

  test('records transactional client, task, dependency, and note events with category filters, pagination, and actor attribution', async () => {
    await request(app)
      .patch(`/api/v1/clients/${clientAId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ name: 'Timeline Corp Updated', status: 'paused' });

    await request(app)
      .patch(`/api/v1/clients/${clientAId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ name: 'Timeline Corp Updated', status: 'paused' });

    const t1 = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Task For Emp One',
        assigned_to: emp1A.user.id,
        priority: 'low',
        due_date: '2099-12-10',
      });
    const t1Id = t1.body.data.id;

    const t2 = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Private Task For Emp Two',
        assigned_to: emp2A.user.id,
        priority: 'high',
        due_date: '2099-12-15',
      });
    const t2Id = t2.body.data.id;

    const tUnassigned = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Unassigned Timeline Task',
        priority: 'medium',
      });
    expect(tUnassigned.status).toBe(201);

    await request(app)
      .patch(`/api/v1/tasks/${t1Id}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        priority: 'high',
        due_date: '2099-12-20',
      });

    await request(app)
      .patch(`/api/v1/tasks/${t1Id}/status`)
      .set('Authorization', `Bearer ${emp1A.token}`)
      .send({ status: 'in_progress' });

    await request(app)
      .patch(`/api/v1/tasks/${t1Id}/status`)
      .set('Authorization', `Bearer ${emp1A.token}`)
      .send({ status: 'done' });

    const depRes = await request(app)
      .post(`/api/v1/tasks/${t2Id}/dependencies`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({ depends_on_task_id: t1Id });
    expect(depRes.status).toBe(201);

    const nRes = await request(app)
      .post(`/api/v1/clients/${clientAId}/notes`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: 'Timeline check note' });
    const noteId = nRes.body.data.id;

    await request(app)
      .patch(`/api/v1/clients/${clientAId}/notes/${noteId}`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ content: 'Timeline check note edited' });

    await request(app)
      .delete(`/api/v1/clients/${clientAId}/notes/${noteId}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const allFeed = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?category=all&page=1&limit=50`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(allFeed.status).toBe(200);
    const actions = allFeed.body.data.map((a) => a.action);
    expect(actions).toContain('CLIENT_CREATED');
    expect(actions).toContain('CLIENT_STATUS_CHANGED');
    expect(actions).toContain('CLIENT_UPDATED');
    expect(actions).not.toContain('TASK_CREATED');
    expect(actions).toContain('TASK_ASSIGNED');
    const assignedDescriptions = allFeed.body.data
      .filter((a) => a.action === 'TASK_ASSIGNED')
      .map((a) => a.description);
    expect(assignedDescriptions).toContain(
      'Assigned task "Unassigned Timeline Task" (Unassigned)'
    );
    expect(actions).toContain('TASK_PRIORITY_CHANGED');
    expect(actions).toContain('TASK_DUE_DATE_CHANGED');
    expect(actions).toContain('TASK_STATUS_CHANGED');
    expect(actions).toContain('TASK_COMPLETED');
    expect(actions).toContain('TASK_DEPENDENCY_ADDED');
    expect(actions).toContain('NOTE_CREATED');
    expect(actions).toContain('NOTE_UPDATED');
    expect(actions).toContain('NOTE_DELETED');

    const statusChangedCount = actions.filter(
      (a) => a === 'CLIENT_STATUS_CHANGED'
    ).length;
    expect(statusChangedCount).toBe(1);

    const clientCat = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?category=client`)
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(clientCat.status).toBe(200);
    expect(clientCat.body.data.every((e) => e.category === 'client')).toBe(true);

    const page1 = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?page=1&limit=3`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(3);
    expect(page1.body.pagination.hasNext).toBe(true);

    const emp1Activity = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?category=task&limit=50`)
      .set('Authorization', `Bearer ${emp1A.token}`);
    expect(emp1Activity.status).toBe(200);
    const emp1Descriptions = emp1Activity.body.data.map((e) => e.description);
    expect(
      emp1Descriptions.some((d) => d.includes('Private Task For Emp Two'))
    ).toBe(false);
    expect(
      emp1Descriptions.some((d) => d.includes('Task For Emp One'))
    ).toBe(true);

    const crossAgency = await request(app)
      .get(`/api/v1/clients/${clientBId}/activity`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossAgency.status).toBe(404);
  });

  test('does not record activity when business operation fails', async () => {
    const beforeFeed = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?category=task&limit=50`)
      .set('Authorization', `Bearer ${adminA.token}`);
    const beforeCount = beforeFeed.body.pagination.total;

    const failedTask = await request(app)
      .post(`/api/v1/clients/${clientAId}/tasks`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .send({
        title: 'Invalid Assignee Task',
        assigned_to: '999999999',
      });
    expect(failedTask.status).toBe(404);

    const afterFeed = await request(app)
      .get(`/api/v1/clients/${clientAId}/activity?category=task&limit=50`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(afterFeed.body.pagination.total).toBe(beforeCount);
  });
});

describe('Client Workspace: Overview Statistics, Upcoming Deadlines & Isolation', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let empA;
  let viewerA;
  let adminB;
  let zeroClientId;
  let statsClientId;
  let completedOnlyClientId;
  let clientBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Overview_Agency_A__',
      name: 'OV Admin A',
      email: 'ov-admin-a@ws.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Overview_Agency_B__',
      name: 'OV Admin B',
      email: 'ov-admin-b@ws.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAs('ov-admin-a@ws.test');
    adminB = await loginAs('ov-admin-b@ws.test');

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'OV Emp',
        email: 'ov-emp-a@ws.test',
        password: PASSWORD,
        role: 'EMPLOYEE',
      });

    await request(app)
      .post('/api/v1/auth/users')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'OV Viewer',
        email: 'ov-view-a@ws.test',
        password: PASSWORD,
        role: 'VIEWER',
      });

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    empA = await loginAs('ov-emp-a@ws.test');
    viewerA = await loginAs('ov-view-a@ws.test');

    const cZero = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Zero Task Client', status: 'active' });
    zeroClientId = cZero.body.data.id;

    const cStats = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        name: 'Stats Client',
        email: 'stats@client.test',
        phone: '9123456789',
        status: 'active',
      });
    statsClientId = cStats.body.data.id;

    const cDone = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Completed Only Client', status: 'active' });
    completedOnlyClientId = cDone.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Foreign Agency Client', status: 'active' });
    clientBId = cB.body.data.id;

    const todayIso = new Date().toISOString().slice(0, 10);

    await request(app)
      .post(`/api/v1/clients/${statsClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Done Task',
        status: 'done',
        priority: 'low',
        due_date: '2020-01-01',
        assigned_to: empA.user.id,
      });

    await request(app)
      .post(`/api/v1/clients/${statsClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Due Today Pending',
        status: 'todo',
        priority: 'high',
        due_date: todayIso,
        assigned_to: empA.user.id,
      });

    await request(app)
      .post(`/api/v1/clients/${statsClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Overdue Active',
        status: 'in_progress',
        priority: 'high',
        due_date: '2020-02-01',
      });

    await request(app)
      .post(`/api/v1/clients/${statsClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'No Deadline Task',
        status: 'todo',
        priority: 'medium',
      });

    await request(app)
      .post(`/api/v1/clients/${completedOnlyClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Finished Task',
        status: 'done',
        priority: 'medium',
        due_date: '2099-12-01',
      });
  });

  afterAll(async () => {
    const agencies = [agencyAId, agencyBId].filter(Boolean);
    if (agencies.length > 0) {
      await prisma.activity_logs.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.client_notes.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.task_dependencies.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.tasks.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.clients.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.email_verification_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.password_reset_tokens.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.sessions.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agency_memberships.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.users.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.security_events.deleteMany({ where: { agency_id: { in: agencies } } });
      await prisma.agencies.deleteMany({ where: { id: { in: agencies } } });
    }
    await prisma.$disconnect();
  });

  test('computes server-side task statistics, upcoming deadlines, recent activity, and handles zero/completed/employee/cross-agency cases', async () => {
    const zeroRes = await request(app)
      .get(`/api/v1/clients/${zeroClientId}/overview`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(zeroRes.status).toBe(200);
    expect(zeroRes.body.data.statistics).toEqual({
      total: 0,
      completed: 0,
      pending: 0,
      inProgress: 0,
      overdue: 0,
      completionPercentage: 0,
    });
    expect(zeroRes.body.data.upcomingDeadlines).toEqual([]);

    const statsRes = await request(app)
      .get(`/api/v1/clients/${statsClientId}/overview`)
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.client.email).toBe('stats@client.test');
    expect(statsRes.body.data.statistics).toEqual({
      total: 4,
      completed: 1,
      pending: 2,
      inProgress: 1,
      overdue: 1,
      completionPercentage: 25,
    });
    expect(statsRes.body.data.upcomingDeadlines.map((t) => t.title)).toEqual([
      'Due Today Pending',
    ]);
    expect(statsRes.body.data.recentActivity.length).toBeGreaterThan(0);

    const empRes = await request(app)
      .get(`/api/v1/clients/${statsClientId}/overview`)
      .set('Authorization', `Bearer ${empA.token}`);
    expect(empRes.status).toBe(200);
    expect(empRes.body.data.taskScope).toBe('assigned_to_me');
    expect(empRes.body.data.statistics).toEqual({
      total: 2,
      completed: 1,
      pending: 1,
      inProgress: 0,
      overdue: 0,
      completionPercentage: 50,
    });

    const empUnassignedRes = await request(app)
      .get(`/api/v1/clients/${zeroClientId}/overview`)
      .set('Authorization', `Bearer ${empA.token}`);
    expect(empUnassignedRes.status).toBe(403);

    const doneRes = await request(app)
      .get(`/api/v1/clients/${completedOnlyClientId}/overview`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.data.statistics).toEqual({
      total: 1,
      completed: 1,
      pending: 0,
      inProgress: 0,
      overdue: 0,
      completionPercentage: 100,
    });
    expect(doneRes.body.data.upcomingDeadlines).toEqual([]);

    const foreignRes = await request(app)
      .get(`/api/v1/clients/${clientBId}/overview`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(foreignRes.status).toBe(404);

    const badIdRes = await request(app)
      .get('/api/v1/clients/bad-id/overview')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(badIdRes.status).toBe(400);

    const empDoneRes = await request(app)
      .patch(`/api/v1/tasks/${statsRes.body.data.upcomingDeadlines[0].id}/status`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({ status: 'done' });
    expect(empDoneRes.status).toBe(200);

    const refreshedOverview = await request(app)
      .get(`/api/v1/clients/${statsClientId}/overview`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(refreshedOverview.status).toBe(200);
    expect(refreshedOverview.body.data.statistics).toEqual({
      total: 4,
      completed: 2,
      pending: 1,
      inProgress: 1,
      overdue: 1,
      completionPercentage: 50,
    });
    expect(
      refreshedOverview.body.data.recentActivity.some(
        (a) => a.action === 'TASK_COMPLETED'
      )
    ).toBe(true);
  });
});
