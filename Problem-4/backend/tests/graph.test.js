import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

const PASSWORD = 'Password123!';

const loginUser = async (email) => {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: PASSWORD,
  });
  expect(res.status).toBe(200);
  return {
    token: res.body?.data?.accessToken,
    user: res.body?.data?.user,
  };
};

const cleanupAgencies = async (ids) => {
  if (!ids || ids.length === 0) return;
  for (const agencyId of ids) {
    await prisma.activity_logs.deleteMany({ where: { agency_id: agencyId } });
    await prisma.client_notes.deleteMany({ where: { agency_id: agencyId } });
    await prisma.task_team_assignments.deleteMany({ where: { agency_id: agencyId } });
    await prisma.task_dependencies.deleteMany({ where: { agency_id: agencyId } });
    await prisma.tasks.deleteMany({ where: { agency_id: agencyId } });
    await prisma.client_team_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.client_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.clients.deleteMany({ where: { agency_id: agencyId } });
    await prisma.team_managers.deleteMany({ where: { agency_id: agencyId } });
    await prisma.team_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.teams.deleteMany({ where: { agency_id: agencyId } });
    await prisma.departments.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agency_memberships.updateMany({
      where: { agency_id: agencyId },
      data: { reports_to_membership_id: null },
    });
    await prisma.sessions.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agency_memberships.deleteMany({ where: { agency_id: agencyId } });
    await prisma.users.deleteMany({ where: { agency_id: agencyId } });
    await prisma.agencies.delete({ where: { id: agencyId } });
  }
  await prisma.security_events.deleteMany({ where: { agency_id: { in: ids } } });
};

describe('Graph Phase 1: Agency Relationship Explorer API Foundation', () => {
  let agencyAId;
  let agencyBId;

  let adminA;
  let empEngA;
  let empMktA;
  let adminB;

  let deptEngId;
  let deptMktId;
  let teamBeId;
  let teamSeoId;
  let clientAlphaId;
  let clientRestrictedId;
  let clientBId;
  let taskAlphaId;
  let taskSecretId;
  let taskBId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: {
        name: { in: ['__GraphP1_Agency_A__', '__GraphP1_Agency_B__'] },
      },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const [regA, regB] = await Promise.all([
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__GraphP1_Agency_A__',
        name: 'Graph Admin A',
        email: 'gp1-admin-a@graph.test',
        password: PASSWORD,
      }),
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__GraphP1_Agency_B__',
        name: 'Graph Admin B',
        email: 'gp1-admin-b@graph.test',
        password: PASSWORD,
      }),
    ]);

    agencyAId = BigInt(regA.body.data.user.agency_id);
    agencyBId = BigInt(regB.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginUser('gp1-admin-a@graph.test');
    adminB = await loginUser('gp1-admin-b@graph.test');

    const createMember = async (name, email, role) => {
      const res = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(res.status).toBe(201);
      return res.body.data.id;
    };

    await createMember('Eng Emp A', 'gp1-eng-a@graph.test', 'EMPLOYEE');
    await createMember('Mkt Emp A', 'gp1-mkt-a@graph.test', 'EMPLOYEE');

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    empEngA = await loginUser('gp1-eng-a@graph.test');
    empMktA = await loginUser('gp1-mkt-a@graph.test');

    const dEng = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph Engineering' });
    deptEngId = dEng.body.data.id;

    const dMkt = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph Marketing' });
    deptMktId = dMkt.body.data.id;

    const tBe = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph Backend', department_id: deptEngId });
    teamBeId = tBe.body.data.id;

    const tSeo = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph SEO', department_id: deptMktId });
    teamSeoId = tSeo.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empEngA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamSeoId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empMktA.user.id });

    const cAlpha = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph Client Alpha' });
    clientAlphaId = cAlpha.body.data.id;

    const cRest = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Graph Client Restricted' });
    clientRestrictedId = cRest.body.data.id;

    const cB = await request(app)
      .post('/api/v1/clients')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Graph Client' });
    clientBId = cB.body.data.id;

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/teams`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ team_id: teamBeId });

    await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empEngA.user.id, access_level: 'VIEW' });

    await request(app)
      .post(`/api/v1/clients/${clientRestrictedId}/access`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: empMktA.user.id, access_level: 'EDIT' });

    const t1 = await request(app)
      .post(`/api/v1/clients/${clientAlphaId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Build Graph Endpoint',
        priority: 'high',
        status: 'in_progress',
        assigned_to: empEngA.user.id,
        team_ids: [teamBeId],
      });
    taskAlphaId = t1.body.data.id;

    const t2 = await request(app)
      .post(`/api/v1/clients/${clientRestrictedId}/tasks`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({
        title: 'Secret SEO Plan',
        priority: 'medium',
        status: 'todo',
        assigned_to: empMktA.user.id,
        team_ids: [teamSeoId],
      });
    taskSecretId = t2.body.data.id;

    const tB = await request(app)
      .post(`/api/v1/clients/${clientBId}/tasks`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({
        title: 'Agency B Confidential Task',
        priority: 'low',
        status: 'todo',
      });
    taskBId = tB.body.data.id;
  }, 45000);

  afterAll(async () => {
    await cleanupAgencies([agencyAId, agencyBId].filter(Boolean));
    await prisma.$disconnect();
  });

  test('requires authentication on graph endpoints', async () => {
    const res = await request(app).get('/api/v1/graph/overview');
    expect(res.status).toBe(401);
  });

  test('returns bounded initial overview with collision-free typed IDs and zero sensitive data', async () => {
    const res = await request(app)
      .get('/api/v1/graph/overview')
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(res.status).toBe(200);
    const { nodes, edges, meta } = res.body.data;
    expect(meta.view).toBe('overview');
    expect(meta.truncated).toBe(false);
    expect(nodes.length).toBeGreaterThanOrEqual(5);

    const ids = nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(`agency:${agencyAId.toString()}`);
    expect(ids).toContain(`department:${deptEngId}`);
    expect(ids).toContain(`team:${teamBeId}`);
    expect(ids).toContain(`client:${clientAlphaId}`);

    expect(
      edges.some(
        (e) =>
          e.relationshipType === 'CLIENT_ASSIGNED_TEAM' &&
          e.source === `client:${clientAlphaId}` &&
          e.target === `team:${teamBeId}`
      )
    ).toBe(true);

    const payloadJson = JSON.stringify(res.body.data);
    expect(payloadJson).not.toContain('gp1-admin-a@graph.test');
    expect(payloadJson).not.toContain('password_hash');
  });

  test('enforces query validation and backend node/edge truncation limits', async () => {
    const invalidMax = await request(app)
      .get('/api/v1/graph/overview?max_nodes=5000')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(invalidMax.status).toBe(400);

    const invalidType = await request(app)
      .get('/api/v1/graph/overview?entity_types=not_valid')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(invalidType.status).toBe(400);

    const invalidNode = await request(app)
      .get('/api/v1/graph/nodes/12345')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(invalidNode.status).toBe(400);

    const truncatedRes = await request(app)
      .get('/api/v1/graph/overview?max_nodes=2&max_edges=1')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(truncatedRes.status).toBe(200);
    expect(truncatedRes.body.data.nodes.length).toBeLessThanOrEqual(2);
    expect(truncatedRes.body.data.edges.length).toBeLessThanOrEqual(1);
    expect(truncatedRes.body.data.meta.truncated).toBe(true);

    const emptySearch = await request(app)
      .get('/api/v1/graph/overview?search=nonexistent_xyz_entity')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(emptySearch.status).toBe(200);
    expect(emptySearch.body.data.nodes).toEqual([]);
    expect(emptySearch.body.data.edges).toEqual([]);
  });

  test('supports progressive node lookup, neighbor expansion, and details separation', async () => {
    const nodeRes = await request(app)
      .get(`/api/v1/graph/nodes/client:${clientAlphaId}`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(nodeRes.status).toBe(200);
    expect(nodeRes.body.data.node.id).toBe(`client:${clientAlphaId}`);

    const neighborsRes = await request(app)
      .get(`/api/v1/graph/nodes/client:${clientAlphaId}/neighbors?depth=1`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(neighborsRes.status).toBe(200);
    const neighborIds = neighborsRes.body.data.nodes.map((n) => n.id);
    expect(neighborIds).toContain(`team:${teamBeId}`);
    expect(neighborIds).toContain(`task:${taskAlphaId}`);

    const detailsRes = await request(app)
      .get(`/api/v1/graph/nodes/team:${teamBeId}/details`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.data.details.type).toBe('team');
    expect(detailsRes.body.data.details.activeMemberCount).toBe(1);
  });

  test('enforces employee authorization and strict cross-agency isolation', async () => {
    const empOverview = await request(app)
      .get('/api/v1/graph/overview')
      .set('Authorization', `Bearer ${empEngA.token}`);
    expect(empOverview.status).toBe(200);
    const empNodeIds = empOverview.body.data.nodes.map((n) => n.id);
    expect(empNodeIds).toContain(`team:${teamBeId}`);
    expect(empNodeIds).toContain(`client:${clientAlphaId}`);
    expect(empNodeIds).not.toContain(`team:${teamSeoId}`);
    expect(empNodeIds).not.toContain(`client:${clientRestrictedId}`);
    expect(empNodeIds).not.toContain(`department:${deptMktId}`);

    for (const forbiddenNode of [
      `client:${clientRestrictedId}`,
      `department:${deptMktId}`,
      `team:${teamSeoId}`,
      `employee:${empMktA.user.id}`,
      `task:${taskSecretId}`,
    ]) {
      const r1 = await request(app)
        .get(`/api/v1/graph/nodes/${forbiddenNode}`)
        .set('Authorization', `Bearer ${empEngA.token}`);
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .get(`/api/v1/graph/nodes/${forbiddenNode}/neighbors`)
        .set('Authorization', `Bearer ${empEngA.token}`);
      expect(r2.status).toBe(403);

      const r3 = await request(app)
        .get(`/api/v1/graph/nodes/${forbiddenNode}/details`)
        .set('Authorization', `Bearer ${empEngA.token}`);
      expect(r3.status).toBe(403);
    }

    for (const crossNode of [
      `agency:${agencyBId.toString()}`,
      `client:${clientBId}`,
      `employee:${adminB.user.id}`,
      `task:${taskBId}`,
    ]) {
      const crossRes = await request(app)
        .get(`/api/v1/graph/nodes/${crossNode}`)
        .set('Authorization', `Bearer ${adminA.token}`);
      expect(crossRes.status).toBe(404);
    }
  });
});
