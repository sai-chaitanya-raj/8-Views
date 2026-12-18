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

describe('Calendar Events, Unscheduled Tasks, RBAC & Rescheduling API', () => {
  let agencyAId;
  let agencyBId;
  let adminA;
  let managerA;
  let empA1;
  let empA2;
  let viewerA;
  let unverifiedA;
  let suspendedA;
  let adminB;
  let clientA1Id;
  let clientA2Id;
  let archivedClientId;
  let clientBId;
  let emp1ScheduledId;
  let emp1BoundaryDec31Id;
  let emp1OverdueId;
  let emp2Jan01Id;
  let emp1UnschedId;
  let emp2UnschedId;
  let unassignedUnschedId;
  let taskBId;

  beforeAll(async () => {
    const regA = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Cal_Test_Agency_A__',
      name: 'Cal Admin A',
      email: 'cal-admin-a@cal.test',
      password: PASSWORD,
    });
    agencyAId = BigInt(regA.body.data.user.agency_id);

    const regB = await request(app).post('/api/v1/auth/register').send({
      agencyName: '__Cal_Test_Agency_B__',
      name: 'Cal Admin B',
      email: 'cal-admin-b@cal.test',
      password: PASSWORD,
    });
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginAs('cal-admin-a@cal.test');
    adminB = await loginAs('cal-admin-b@cal.test');

    const createMember = (name, email, role) =>
      request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });

    await createMember('Cal Manager A', 'cal-mgr-a@cal.test', 'MANAGER');
    await createMember('Cal Emp A1', 'cal-emp1-a@cal.test', 'EMPLOYEE');
    await createMember('Cal Emp A2', 'cal-emp2-a@cal.test', 'EMPLOYEE');
    await createMember('Cal Viewer A', 'cal-view-a@cal.test', 'VIEWER');
    await createMember('Cal Unverified', 'cal-unv-a@cal.test', 'EMPLOYEE');
    const susp = await createMember(
      'Cal Suspended',
      'cal-susp-a@cal.test',
      'EMPLOYEE'
    );

    await prisma.users.updateMany({
      where: { agency_id: agencyAId, email: { not: 'cal-unv-a@cal.test' } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    managerA = await loginAs('cal-mgr-a@cal.test');
    empA1 = await loginAs('cal-emp1-a@cal.test');
    empA2 = await loginAs('cal-emp2-a@cal.test');
    viewerA = await loginAs('cal-view-a@cal.test');
    unverifiedA = await loginAs('cal-unv-a@cal.test');
    suspendedA = await loginAs('cal-susp-a@cal.test');

    await request(app)
      .patch(`/api/v1/auth/users/${susp.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    const c1 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Calendar Client One' });
    clientA1Id = c1.body.data.id;

    const c2 = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Calendar Client Two' });
    clientA2Id = c2.body.data.id;

    const cArch = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Calendar Archived Client' });
    archivedClientId = cArch.body.data.id;

    await request(app)
      .post(`/api/v1/clients/${archivedClientId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Archived Client Event',
        due_date: '2026-12-15',
        assigned_to: empA1.user.id,
      });

    await request(app)
      .patch(`/api/v1/clients/${archivedClientId}/archive`)
      .set('Authorization', `Bearer ${adminA.token}`);

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Calendar Client' });
    clientBId = cB.body.data.id;

    const createTask = (cid, payload) =>
      request(app)
        .post(`/api/v1/clients/${cid}/tasks`)
        .set('Authorization', `Bearer ${managerA.token}`)
        .send(payload);

    emp1ScheduledId = (
      await createTask(clientA1Id, {
        title: 'Dec 15 Emp1 High',
        due_date: '2026-12-15',
        priority: 'high',
        assigned_to: empA1.user.id,
      })
    ).body.data.id;

    emp1BoundaryDec31Id = (
      await createTask(clientA1Id, {
        title: 'Year End Dec 31 Done',
        due_date: '2026-12-31',
        priority: 'low',
        status: 'done',
        assigned_to: empA1.user.id,
      })
    ).body.data.id;

    emp1OverdueId = (
      await createTask(clientA1Id, {
        title: 'Past Overdue Dec 05',
        due_date: '2026-12-05',
        priority: 'high',
        status: 'in_progress',
        assigned_to: empA1.user.id,
      })
    ).body.data.id;

    emp2Jan01Id = (
      await createTask(clientA2Id, {
        title: 'New Year Jan 01 Emp2',
        due_date: '2027-01-01',
        priority: 'medium',
        assigned_to: empA2.user.id,
      })
    ).body.data.id;

    await createTask(clientA2Id, {
      title: 'Leap Day 2028 Task',
      due_date: '2028-02-29',
      priority: 'medium',
      assigned_to: empA2.user.id,
    });

    emp1UnschedId = (
      await createTask(clientA1Id, {
        title: 'Unscheduled Emp1 Task',
        priority: 'high',
        assigned_to: empA1.user.id,
      })
    ).body.data.id;

    emp2UnschedId = (
      await createTask(clientA2Id, {
        title: 'Unscheduled Emp2 Task',
        priority: 'medium',
        assigned_to: empA2.user.id,
      })
    ).body.data.id;

    unassignedUnschedId = (
      await createTask(clientA2Id, {
        title: 'Unscheduled Unassigned Task',
        priority: 'low',
      })
    ).body.data.id;

    taskBId = (
      await request(app)
        .post(`/api/v1/clients/${clientBId}/tasks`)
        .set('Authorization', `Bearer ${adminB.token}`)
        .send({
          title: 'Agency B Dec 15 Event',
          due_date: '2026-12-15',
        })
    ).body.data.id;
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

  test('enforces inclusive start, exclusive end, leap day, year boundary, and excludes archived/unscheduled/foreign tasks', async () => {
    const decRes = await request(app)
      .get('/api/v1/calendar/events?start=2026-12-01&end=2027-01-01')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(decRes.status).toBe(200);
    const decIds = decRes.body.data.events.map((e) => e.id);
    expect(decIds).toEqual(
      expect.arrayContaining([
        emp1ScheduledId,
        emp1BoundaryDec31Id,
        emp1OverdueId,
      ])
    );
    expect(decIds).not.toContain(emp2Jan01Id);
    expect(decIds).not.toContain(emp1UnschedId);
    expect(decIds).not.toContain(taskBId);

    for (const ev of decRes.body.data.events) {
      expect(ev.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(ev.allDay).toBe(true);
      expect(ev.extendedProps.client.name).not.toBe('Calendar Archived Client');
    }

    expect(decRes.body.data.overview.total).toBe(3);
    expect(decRes.body.data.overview.completed).toBe(1);
    expect(decRes.body.data.overview.active).toBe(2);

    const yearBoundaryRes = await request(app)
      .get('/api/calendar/events?start=2026-12-31&end=2027-01-02')
      .set('Authorization', `Bearer ${managerA.token}`);
    expect(yearBoundaryRes.status).toBe(200);
    expect(yearBoundaryRes.body.data.events.map((e) => e.id).sort()).toEqual(
      [emp1BoundaryDec31Id, emp2Jan01Id].sort()
    );

    const leapRes = await request(app)
      .get('/api/v1/calendar/events?start=2028-02-28&end=2028-03-01')
      .set('Authorization', `Bearer ${viewerA.token}`);
    expect(leapRes.status).toBe(200);
    expect(leapRes.body.data.events[0].start).toBe('2028-02-29');
  });

  test('validates range bounds, rejects invalid/excessive/unknown params, and enforces multi-tenant & role authorization', async () => {
    expect((await request(app).get('/api/v1/calendar/events?start=2026-12-01&end=2027-01-01')).status).toBe(401);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-12-01&end=2027-01-01')
          .set('Authorization', `Bearer ${unverifiedA.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-12-01&end=2027-01-01')
          .set('Authorization', `Bearer ${suspendedA.token}`)
      ).status
    ).toBe(401);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-02-30&end=2026-03-05')
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-12-10&end=2026-12-10')
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-01-01&end=2028-01-01')
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&rogue=1')
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(400);

    const empOwn = await request(app)
      .get('/api/v1/calendar/events?start=2026-12-01&end=2027-02-01')
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empOwn.status).toBe(200);
    expect(empOwn.body.data.events.every((e) => e.extendedProps.assigned_to === empA1.user.id)).toBe(true);

    expect(
      (
        await request(app)
          .get(`/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&assigneeId=${empA2.user.id}`)
          .set('Authorization', `Bearer ${empA1.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&clientId=${clientA2Id}`)
          .set('Authorization', `Bearer ${empA1.token}`)
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get(`/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&assigneeId=${adminB.user.id}`)
          .set('Authorization', `Bearer ${managerA.token}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&clientId=${clientBId}`)
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/v1/calendar/events?start=2026-12-01&end=2027-01-01&clientId=${archivedClientId}`)
          .set('Authorization', `Bearer ${adminA.token}`)
      ).status
    ).toBe(404);
  });

  test('supports paginated unscheduled tasks and authorized rescheduling with optimistic lock', async () => {
    const page1 = await request(app)
      .get('/api/v1/calendar/unscheduled?page=1&limit=2')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.pagination.total).toBe(3);
    expect(page1.body.pagination.hasNext).toBe(true);
    expect(page1.body.data.length).toBe(2);

    const empUnsched = await request(app)
      .get('/api/v1/calendar/unscheduled?page=1&limit=10')
      .set('Authorization', `Bearer ${empA1.token}`);
    expect(empUnsched.status).toBe(200);
    expect(empUnsched.body.data.map((t) => t.id)).toEqual([emp1UnschedId]);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1ScheduledId}`)
          .set('Authorization', `Bearer ${empA1.token}`)
          .send({ due_date: '2026-12-20' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${emp1ScheduledId}`)
          .set('Authorization', `Bearer ${viewerA.token}`)
          .send({ due_date: '2026-12-20' })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${taskBId}`)
          .set('Authorization', `Bearer ${adminA.token}`)
          .send({ due_date: '2026-12-20' })
      ).status
    ).toBe(404);

    const conflictRes = await request(app)
      .patch(`/api/v1/tasks/${emp1UnschedId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .set('X-Expected-Updated-At', '2020-01-01T00:00:00.000Z')
      .send({ due_date: '2026-12-18' });
    expect(conflictRes.status).toBe(409);

    const currentTask = empUnsched.body.data[0];
    const rescheduled = await request(app)
      .patch(`/api/v1/tasks/${emp1UnschedId}`)
      .set('Authorization', `Bearer ${managerA.token}`)
      .set('X-Expected-Updated-At', currentTask.updated_at)
      .send({ due_date: '2026-12-18' });
    expect(rescheduled.status).toBe(200);
    expect(rescheduled.body.data.due_date).toBe('2026-12-18');

    const dbRow = await prisma.tasks.findUnique({
      where: { id: BigInt(emp1UnschedId) },
    });
    expect(dbRow.due_date.toISOString().slice(0, 10)).toBe('2026-12-18');

    expect(emp2UnschedId).toBeTruthy();
    expect(unassignedUnschedId).toBeTruthy();
  });
});
