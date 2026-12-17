import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('Tasks API (Authenticated + Agency Scoped)', () => {
  let token;
  let testAgencyId;
  let activeClient;
  let archivedClient;

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send({
      agencyName: '__Jest_Task_Test_Agency__',
      name: 'Task Tester',
      email: 'task-tester@example.com',
      password: 'Password123!',
    });
    token = res.body.data.token;
    testAgencyId = BigInt(res.body.data.user.agency_id);
    await prisma.users.updateMany({
      where: { agency_id: testAgencyId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    activeClient = await prisma.clients.create({
      data: {
        agency_id: testAgencyId,
        name: 'Task Active Client',
        status: 'active',
      },
    });

    archivedClient = await prisma.clients.create({
      data: {
        agency_id: testAgencyId,
        name: 'Task Archived Client',
        status: 'active',
        archived_at: new Date(),
      },
    });
  });

  afterAll(async () => {
    if (testAgencyId) {
      await prisma.tasks.deleteMany({ where: { agency_id: testAgencyId } });
      await prisma.clients.deleteMany({ where: { agency_id: testAgencyId } });
      await prisma.users.deleteMany({ where: { agency_id: testAgencyId } });
      await prisma.agencies.delete({ where: { id: testAgencyId } });
    }
    await prisma.$disconnect();
  });

  test('rejects empty task title and invalid calendar due_date with 400', async () => {
    const emptyTitle = await request(app)
      .post(`/api/clients/${activeClient.id}/tasks`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: '   ', due_date: '2026-12-20' });

    expect(emptyTitle.status).toBe(400);
    expect(emptyTitle.body.errors[0].field).toBe('title');

    const badDate = await request(app)
      .post(`/api/clients/${activeClient.id}/tasks`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Valid Title', due_date: '2026-02-30' });

    expect(badDate.status).toBe(400);
    expect(badDate.body.errors[0].field).toBe('due_date');
  });

  test('prevents creating or listing tasks for archived clients', async () => {
    const res = await request(app)
      .post(`/api/clients/${archivedClient.id}/tasks`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Should Fail' });

    expect(res.status).toBe(404);
  });

  test('creates task, lists tasks for client, and updates status', async () => {
    const created = await request(app)
      .post(`/api/clients/${activeClient.id}/tasks`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Launch SEO campaign',
        due_date: '2026-12-15',
        status: 'todo',
      });

    expect(created.status).toBe(201);
    expect(created.body.data.due_date).toBe('2026-12-15');
    const taskId = created.body.data.id;

    const listed = await request(app)
      .get(`/api/clients/${activeClient.id}/tasks`)
      .set('Authorization', `Bearer ${token}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.some((t) => t.id === taskId)).toBe(true);

    const updatedStatus = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'in_progress' });

    expect(updatedStatus.status).toBe(200);
    expect(updatedStatus.body.data.status).toBe('in_progress');

    const invalidStatus = await request(app)
      .patch(`/api/tasks/${taskId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled' });

    expect(invalidStatus.status).toBe(400);
  });
});
