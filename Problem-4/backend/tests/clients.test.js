import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('Clients API (Authenticated + Agency Scoped)', () => {
  let token;
  let testAgencyId;

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send({
      agencyName: '__Jest_Client_Test_Agency__',
      name: 'Client Tester',
      email: 'client-tester@example.com',
      password: 'Password123!',
    });
    token = res.body.data.token;
    testAgencyId = BigInt(res.body.data.user.agency_id);
    await prisma.users.updateMany({
      where: { agency_id: testAgencyId },
      data: { email_verified: true, email_verified_at: new Date() },
    });
  });

  afterAll(async () => {
    if (testAgencyId) {
      await prisma.clients.deleteMany({ where: { agency_id: testAgencyId } });
      await prisma.users.deleteMany({ where: { agency_id: testAgencyId } });
      await prisma.agencies.delete({ where: { id: testAgencyId } });
    }
    await prisma.$disconnect();
  });

  test('rejects empty client name and invalid email with 400', async () => {
    const emptyRes = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '   ', status: 'active' });

    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.success).toBe(false);
    expect(emptyRes.body.errors[0].field).toBe('name');

    const badEmailRes = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Valid Client', email: 'not-an-email' });

    expect(badEmailRes.status).toBe(400);
    expect(badEmailRes.body.errors[0].field).toBe('email');
  });

  test('rejects invalid clientId cleanly', async () => {
    const badId = await request(app)
      .get('/api/clients/abc')
      .set('Authorization', `Bearer ${token}`);
    expect(badId.status).toBe(400);
  });

  test('creates, lists, searches, edits, and archives a client', async () => {
    const created = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Alpha Design Co',
        email: 'hello@alpha.test',
        status: 'active',
      });

    expect(created.status).toBe(201);
    const clientId = created.body.data.id;

    const edited = await request(app)
      .patch(`/api/clients/${clientId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Alpha Studio', status: 'paused' });

    expect(edited.status).toBe(200);
    expect(edited.body.data.name).toBe('Alpha Studio');
    expect(edited.body.data.status).toBe('paused');

    const searched = await request(app)
      .get('/api/clients?search=studio')
      .set('Authorization', `Bearer ${token}`);
    expect(searched.status).toBe(200);
    expect(searched.body.data.some((c) => c.id === clientId)).toBe(true);

    const archived = await request(app)
      .patch(`/api/clients/${clientId}/archive`)
      .set('Authorization', `Bearer ${token}`);
    expect(archived.status).toBe(200);
    expect(archived.body.data.archived_at).toBeTruthy();

    const hiddenInList = await request(app)
      .get('/api/clients')
      .set('Authorization', `Bearer ${token}`);
    expect(hiddenInList.body.data.some((c) => c.id === clientId)).toBe(false);

    const hiddenById = await request(app)
      .get(`/api/clients/${clientId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(hiddenById.status).toBe(404);
  });

  test('paginates client list accurately and rejects bad query params', async () => {
    for (let i = 1; i <= 5; i++) {
      await request(app)
        .post('/api/clients')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `Paged Client ${i}`, status: 'active' });
    }

    const page1 = await request(app)
      .get('/api/clients?page=1&limit=2')
      .set('Authorization', `Bearer ${token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.pagination).toMatchObject({
      total: 5,
      page: 1,
      limit: 2,
      totalPages: 3,
      hasNext: true,
      hasPrev: false,
    });

    const page3 = await request(app)
      .get('/api/clients?page=3&limit=2')
      .set('Authorization', `Bearer ${token}`);
    expect(page3.status).toBe(200);
    expect(page3.body.data).toHaveLength(1);
    expect(page3.body.pagination.hasNext).toBe(false);
    expect(page3.body.pagination.hasPrev).toBe(true);

    const badPage = await request(app)
      .get('/api/clients?page=0')
      .set('Authorization', `Bearer ${token}`);
    expect(badPage.status).toBe(400);
  });
});
