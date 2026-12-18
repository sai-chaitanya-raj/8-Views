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
