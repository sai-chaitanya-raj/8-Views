const request = require('supertest');
const app = require('../src/app');
const prisma = require('../src/lib/prisma');

describe('Task Dependencies & Cycle Detection (Level 3)', () => {
  let tokenA;
  let tokenB;
  let agencyAId;
  let agencyBId;
  let taskAId;
  let taskBId;
  let taskCId;
  let foreignTaskId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/auth/register').send({
      agencyName: '__Dep_Agency_A__',
      name: 'Dep User A',
      email: 'dep-a@example.com',
      password: 'Password123!',
    });
    tokenA = regA.body.data.token;
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/auth/register').send({
      agencyName: '__Dep_Agency_B__',
      name: 'Dep User B',
      email: 'dep-b@example.com',
      password: 'Password123!',
    });
    tokenB = regB.body.data.token;
    agencyBId = BigInt(regB.body.data.user.agency_id);

    const clientA = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Dep Client A' });

    const clientB = await request(app)
      .post('/api/clients')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Dep Client B' });

    const tA = await request(app)
      .post(`/api/clients/${clientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Task A' });
    const tB = await request(app)
      .post(`/api/clients/${clientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Task B' });
    const tC = await request(app)
      .post(`/api/clients/${clientA.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Task C' });
    const tForeign = await request(app)
      .post(`/api/clients/${clientB.body.data.id}/tasks`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Foreign Task' });

    taskAId = tA.body.data.id;
    taskBId = tB.body.data.id;
    taskCId = tC.body.data.id;
    foreignTaskId = tForeign.body.data.id;
  });

  afterAll(async () => {
    for (const agencyId of [agencyAId, agencyBId]) {
      if (agencyId) {
        await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
        await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
        await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
        await prisma.users.deleteMany({ where: { agency_id: agencyId } });
        await prisma.agencies.delete({ where: { id: agencyId } });
      }
    }
    await prisma.$disconnect();
  });

  test('rejects self-dependency and cross-agency dependency', async () => {
    const selfDep = await request(app)
      .post(`/api/tasks/${taskAId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: taskAId });
    expect(selfDep.status).toBe(400);

    const crossAgencyDep = await request(app)
      .post(`/api/tasks/${taskAId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: foreignTaskId });
    expect(crossAgencyDep.status).toBe(404);
  });

  test('rejects direct and multi-hop circular dependency loops', async () => {
    // A depends on B
    const ab = await request(app)
      .post(`/api/tasks/${taskAId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: taskBId });
    expect(ab.status).toBe(201);

    // Direct loop: B depends on A -> rejected
    const ba = await request(app)
      .post(`/api/tasks/${taskBId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: taskAId });
    expect(ba.status).toBe(400);
    expect(ba.body.message).toMatch(/circular/i);

    // B depends on C (valid chain: A -> B -> C)
    const bc = await request(app)
      .post(`/api/tasks/${taskBId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: taskCId });
    expect(bc.status).toBe(201);

    // 3-node loop: C depends on A -> rejected
    const ca = await request(app)
      .post(`/api/tasks/${taskCId}/dependencies`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ depends_on_task_id: taskAId });
    expect(ca.status).toBe(400);
    expect(ca.body.message).toMatch(/circular/i);
  });

  test('blocks in_progress until all prerequisite tasks are done', async () => {
    // Task A depends on Task B (todo), Task B depends on Task C (todo)
    const blockedA = await request(app)
      .patch(`/api/tasks/${taskAId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'in_progress' });
    expect(blockedA.status).toBe(400);
    expect(blockedA.body.message).toMatch(/prerequisite/i);

    const blockedB = await request(app)
      .patch(`/api/tasks/${taskBId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'in_progress' });
    expect(blockedB.status).toBe(400);

    // Complete Task C -> Task B can now move to in_progress and done
    const doneC = await request(app)
      .patch(`/api/tasks/${taskCId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'done' });
    expect(doneC.status).toBe(200);

    const inProgB = await request(app)
      .patch(`/api/tasks/${taskBId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'in_progress' });
    expect(inProgB.status).toBe(200);

    // Task A is still blocked while Task B is in_progress (not done)
    const stillBlockedA = await request(app)
      .patch(`/api/tasks/${taskAId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'in_progress' });
    expect(stillBlockedA.status).toBe(400);

    // Mark Task B done -> Task A can now move to in_progress
    await request(app)
      .patch(`/api/tasks/${taskBId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'done' });

    const unblockedA = await request(app)
      .patch(`/api/tasks/${taskAId}/status`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ status: 'in_progress' });
    expect(unblockedA.status).toBe(200);
    expect(unblockedA.body.data.status).toBe('in_progress');
  });

  test('removes dependency cleanly', async () => {
    const removed = await request(app)
      .delete(`/api/tasks/${taskAId}/dependencies/${taskBId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data).toHaveLength(0);
  });
});
