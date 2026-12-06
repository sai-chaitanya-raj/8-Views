const request = require('supertest');
const app = require('../src/app');
const prisma = require('../src/lib/prisma');

describe('Clients API (Level 1 & Level 2)', () => {
  let testAgency;

  beforeAll(async () => {
    testAgency = await prisma.agencies.create({
      data: { name: '__Jest_Client_Test_Agency__' },
    });
  });

  afterAll(async () => {
    if (testAgency) {
      await prisma.clients.deleteMany({
        where: { agency_id: testAgency.id },
      });
      await prisma.agencies.delete({
        where: { id: testAgency.id },
      });
    }
    await prisma.$disconnect();
  });

  test('rejects empty client name and invalid email with 400', async () => {
    const emptyRes = await request(app)
      .post(`/api/agencies/${testAgency.id}/clients`)
      .send({ name: '   ', status: 'active' });

    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.success).toBe(false);
    expect(emptyRes.body.errors[0].field).toBe('name');

    const badEmailRes = await request(app)
      .post(`/api/agencies/${testAgency.id}/clients`)
      .send({ name: 'Valid Client', email: 'not-an-email' });

    expect(badEmailRes.status).toBe(400);
    expect(badEmailRes.body.errors[0].field).toBe('email');
  });

  test('rejects invalid agencyId and non-existent agency cleanly', async () => {
    const badId = await request(app).get('/api/agencies/abc/clients');
    expect(badId.status).toBe(400);

    const missingAgency = await request(app)
      .post('/api/agencies/999999999/clients')
      .send({ name: 'Orphan Client' });
    expect(missingAgency.status).toBe(404);
  });

  test('creates, lists, searches, edits, and archives a client', async () => {
    const created = await request(app)
      .post(`/api/agencies/${testAgency.id}/clients`)
      .send({
        name: 'Alpha Design Co',
        email: 'hello@alpha.test',
        status: 'active',
      });

    expect(created.status).toBe(201);
    const clientId = created.body.data.id;

    const edited = await request(app)
      .patch(`/api/agencies/${testAgency.id}/clients/${clientId}`)
      .send({ name: 'Alpha Studio', status: 'paused' });

    expect(edited.status).toBe(200);
    expect(edited.body.data.name).toBe('Alpha Studio');
    expect(edited.body.data.status).toBe('paused');

    const searched = await request(app).get(
      `/api/agencies/${testAgency.id}/clients?search=studio`
    );
    expect(searched.status).toBe(200);
    expect(searched.body.data.some((c) => c.id === clientId)).toBe(true);

    const archived = await request(app).patch(
      `/api/agencies/${testAgency.id}/clients/${clientId}/archive`
    );
    expect(archived.status).toBe(200);
    expect(archived.body.data.archived_at).toBeTruthy();

    const hiddenInList = await request(app).get(
      `/api/agencies/${testAgency.id}/clients`
    );
    expect(hiddenInList.body.data.some((c) => c.id === clientId)).toBe(false);

    const hiddenById = await request(app).get(
      `/api/agencies/${testAgency.id}/clients/${clientId}`
    );
    expect(hiddenById.status).toBe(404);
  });

  test('paginates client list accurately and rejects bad query params', async () => {
    for (let i = 1; i <= 5; i++) {
      await request(app)
        .post(`/api/agencies/${testAgency.id}/clients`)
        .send({ name: `Paged Client ${i}`, status: 'active' });
    }

    const page1 = await request(app).get(
      `/api/agencies/${testAgency.id}/clients?page=1&limit=2`
    );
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

    const page3 = await request(app).get(
      `/api/agencies/${testAgency.id}/clients?page=3&limit=2`
    );
    expect(page3.status).toBe(200);
    expect(page3.body.data).toHaveLength(1);
    expect(page3.body.pagination.hasNext).toBe(false);
    expect(page3.body.pagination.hasPrev).toBe(true);

    const badPage = await request(app).get(
      `/api/agencies/${testAgency.id}/clients?page=0`
    );
    expect(badPage.status).toBe(400);
  });
});
