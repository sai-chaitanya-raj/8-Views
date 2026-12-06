const request = require('supertest');
const app = require('../src/app');
const prisma = require('../src/lib/prisma');

describe('Overdue Tasks Dashboard API (Level 4)', () => {
  let tokenA;
  let tokenB;
  let agencyAId;
  let agencyBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/auth/register').send({
      agencyName: '__Overdue_Agency_A__',
      name: 'Overdue User A',
      email: 'overdue-a@example.com',
      password: 'Password123!',
    });
    tokenA = regA.body.data.token;
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/auth/register').send({
      agencyName: '__Overdue_Agency_B__',
      name: 'Overdue User B',
      email: 'overdue-b@example.com',
      password: 'Password123!',
    });
    tokenB = regB.body.data.token;
    agencyBId = BigInt(regB.body.data.user.agency_id);

    const activeClientA = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Active Overdue Client' });

    const archivedClientA = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Archived Client' });

    const clientB = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Agency B Client' });

    // Overdue todo task (should appear)
    await request(app)
      .post(`/api/clients/${activeClientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Past Due Todo', due_date: '2020-01-15', status: 'todo' });

    // Overdue done task (should NOT appear)
    await request(app)
      .post(`/api/clients/${activeClientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Past Due Done', due_date: '2020-01-15', status: 'done' });

    // Future task (should NOT appear)
    await request(app)
      .post(`/api/clients/${activeClientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Future Task', due_date: '2099-01-15', status: 'todo' });

    // Task under archived client (should NOT appear once archived)
    await request(app)
      .post(`/api/clients/${archivedClientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Archived Client Task', due_date: '2020-01-15', status: 'todo' });
    await request(app)
      .patch(`/api/clients/${archivedClientA.body.data.id}/archive`)
      .set('Authorization', `Bearer ${tokenA}`);

    // Agency B overdue task (must NOT leak to Agency A)
    await request(app)
      .post(`/api/clients/${clientB.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Agency B Overdue', due_date: '2020-01-15', status: 'todo' });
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

  test('returns only non-done overdue tasks for non-archived clients in caller agency', async () => {
    const res = await request(app)
      .get('/api/tasks/overdue')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0].title).toBe('Past Due Todo');
    expect(res.body.data[0].client.name).toBe('Active Overdue Client');
    expect(res.body.data[0].days_overdue).toBeGreaterThan(0);
  });
});
