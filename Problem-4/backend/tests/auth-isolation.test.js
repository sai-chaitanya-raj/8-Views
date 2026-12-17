import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('Auth & Multi-Agency Data Isolation (Level 3)', () => {
  let tokenA;
  let tokenB;
  let agencyAId;
  let agencyBId;
  let clientBId;
  let taskBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/auth/register').send({
      agencyName: '__Isolation_Agency_A__',
      name: 'User A',
      email: 'user-a@isolation.test',
      password: 'Password123!',
    });
    tokenA = regA.body.data.token;
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/auth/register').send({
      agencyName: '__Isolation_Agency_B__',
      name: 'User B',
      email: 'user-b@isolation.test',
      password: 'Password123!',
    });
    tokenB = regB.body.data.token;
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    const clientB = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Agency B Secret Client', status: 'active' });
    clientBId = clientB.body.data.id;

    const taskB = await request(app)
      .post(`/api/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Agency B Secret Task' });
    taskBId = taskB.body.data.id;
  });

  afterAll(async () => {
    for (const agencyId of [agencyAId, agencyBId]) {
      if (agencyId) {
        await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
        await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
        await prisma.users.deleteMany({ where: { agency_id: agencyId } });
        await prisma.agencies.delete({ where: { id: agencyId } });
      }
    }
    await prisma.$disconnect();
  });

  test('blocks unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/clients');
    expect(res.status).toBe(401);

    const badToken = await request(app)
      .get('/api/clients')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badToken.status).toBe(401);
  });

  test('Agency A cannot see Agency B clients in list or by guessing clientId', async () => {
    const listA = await request(app)
      .get('/api/clients')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data.some((c) => c.id === clientBId)).toBe(false);

    const getById = await request(app)
      .get(`/api/clients/${clientBId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(getById.status).toBe(404);

    const patchClient = await request(app)
      .patch(`/api/clients/${clientBId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Hacked Name' });
    expect(patchClient.status).toBe(404);

    const archiveClient = await request(app)
      .patch(`/api/clients/${clientBId}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(archiveClient.status).toBe(404);

    const verifyB = await request(app)
      .get(`/api/clients/${clientBId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(verifyB.status).toBe(200);
    expect(verifyB.body.data.name).toBe('Agency B Secret Client');
  });

  test('Agency A cannot list, create, or modify Agency B tasks by guessing IDs', async () => {
    const listTasks = await request(app)
      .get(`/api/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listTasks.status).toBe(404);

    const createTask = await request(app)
      .post(`/api/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Cross-tenant injection' });
    expect(createTask.status).toBe(404);

    const patchTask = await request(app)
      .patch(`/api/tasks/${taskBId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'done' });
    expect(patchTask.status).toBe(404);
  });
});
