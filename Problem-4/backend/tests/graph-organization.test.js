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

describe('Graph Phase 2: Organization Graph (Departments, Teams & Employees)', () => {
  let agencyAId;
  let agencyBId;
  let emptyAgencyId;

  let adminA;
  let leadMgrA;
  let multiDevA;
  let seoEmpA;
  let suspendedEmpA;
  let removedMemberEmpA;
  let adminB;
  let emptyAdmin;

  let deptEngId;
  let deptMktId;
  let deptBId;
  let teamBeId;
  let teamFeId;
  let teamSeoId;
  let teamBId;

  beforeAll(async () => {
    const stale = await prisma.agencies.findMany({
      where: {
        name: {
          in: [
            '__GraphP2_Org_A__',
            '__GraphP2_Org_B__',
            '__GraphP2_Org_Empty__',
          ],
        },
      },
      select: { id: true },
    });
    await cleanupAgencies(stale.map((a) => a.id));

    const [regA, regB, regEmpty] = await Promise.all([
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__GraphP2_Org_A__',
        name: 'CEO Alice',
        email: 'gp2-ceo-a@orggraph.test',
        password: PASSWORD,
      }),
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__GraphP2_Org_B__',
        name: 'CEO Bob',
        email: 'gp2-ceo-b@orggraph.test',
        password: PASSWORD,
      }),
      request(app).post('/api/v1/auth/register').send({
        agencyName: '__GraphP2_Org_Empty__',
        name: 'Empty Lead',
        email: 'gp2-empty@orggraph.test',
        password: PASSWORD,
      }),
    ]);

    agencyAId = BigInt(regA.body.data.user.agency_id);
    agencyBId = BigInt(regB.body.data.user.agency_id);
    emptyAgencyId = BigInt(regEmpty.body.data.user.agency_id);

    await prisma.users.updateMany({
      where: { agency_id: { in: [agencyAId, agencyBId, emptyAgencyId] } },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    adminA = await loginUser('gp2-ceo-a@orggraph.test');
    adminB = await loginUser('gp2-ceo-b@orggraph.test');
    emptyAdmin = await loginUser('gp2-empty@orggraph.test');

    const createMember = async (name, email, role) => {
      const res = await request(app)
        .post('/api/v1/auth/users')
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ name, email, password: PASSWORD, role });
      expect(res.status).toBe(201);
      return res.body.data.id;
    };

    const leadId = await createMember(
      'Engineering Lead',
      'gp2-lead-a@orggraph.test',
      'MANAGER'
    );
    const multiId = await createMember(
      'Multi Team Dev',
      'gp2-multi-a@orggraph.test',
      'EMPLOYEE'
    );
    const seoId = await createMember(
      'SEO Specialist',
      'gp2-seo-a@orggraph.test',
      'EMPLOYEE'
    );
    const suspId = await createMember(
      'Suspended Member',
      'gp2-susp-a@orggraph.test',
      'EMPLOYEE'
    );
    const remId = await createMember(
      'Former Backend Member',
      'gp2-rem-a@orggraph.test',
      'EMPLOYEE'
    );

    await prisma.users.updateMany({
      where: { agency_id: agencyAId },
      data: { email_verified: true, email_verified_at: new Date() },
    });

    await request(app)
      .patch(`/api/v1/hierarchy/users/${leadId}/job-title`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ job_title: 'VP Engineering' });

    await request(app)
      .patch(`/api/v1/hierarchy/users/${multiId}/job-title`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ job_title: 'Staff Fullstack Engineer' });

    await request(app)
      .post(`/api/v1/hierarchy/users/${multiId}/manager`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ manager_user_id: leadId });

    await request(app)
      .post(`/api/v1/hierarchy/users/${leadId}/manager`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ manager_user_id: adminA.user.id });

    await request(app)
      .patch(`/api/v1/auth/users/${suspId}/status`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ status: 'SUSPENDED' });

    leadMgrA = await loginUser('gp2-lead-a@orggraph.test');
    multiDevA = await loginUser('gp2-multi-a@orggraph.test');
    seoEmpA = await loginUser('gp2-seo-a@orggraph.test');
    suspendedEmpA = { id: suspId };
    removedMemberEmpA = { id: remId };

    const dEng = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Engineering Dept', description: 'Core product builds' });
    deptEngId = dEng.body.data.id;

    const dMkt = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Marketing Dept', description: 'Growth campaigns' });
    deptMktId = dMkt.body.data.id;

    const dB = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Dept' });
    deptBId = dB.body.data.id;

    const tBe = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Backend Team', department_id: deptEngId });
    teamBeId = tBe.body.data.id;

    const tFe = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'Frontend Team', department_id: deptEngId });
    teamFeId = tFe.body.data.id;

    const tSeo = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ name: 'SEO Team', department_id: deptMktId });
    teamSeoId = tSeo.body.data.id;

    const tB = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ name: 'Agency B Team', department_id: deptBId });
    teamBId = tB.body.data.id;

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: leadMgrA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamFeId}/managers`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: leadMgrA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: multiDevA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamFeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: multiDevA.user.id });

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: suspendedEmpA.id });

    await request(app)
      .post(`/api/v1/teams/${teamBeId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: removedMemberEmpA.id });

    await request(app)
      .delete(`/api/v1/teams/${teamBeId}/members/${removedMemberEmpA.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    await request(app)
      .post(`/api/v1/teams/${teamSeoId}/members`)
      .set('Authorization', `Bearer ${adminA.token}`)
      .send({ user_id: seoEmpA.user.id });
  }, 45000);

  afterAll(async () => {
    await cleanupAgencies([agencyAId, agencyBId, emptyAgencyId].filter(Boolean));
    await prisma.$disconnect();
  });

  test('organization overview returns compact agency/departments/teams without client/task/employee bloat', async () => {
    const res = await request(app)
      .get('/api/v1/graph/organization/overview')
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(res.status).toBe(200);
    const { nodes, edges, meta } = res.body.data;
    expect(meta.view).toBe('organization_overview');

    const entityTypes = new Set(nodes.map((n) => n.entityType));
    expect(entityTypes.has('agency')).toBe(true);
    expect(entityTypes.has('department')).toBe(true);
    expect(entityTypes.has('team')).toBe(true);
    expect(entityTypes.has('employee')).toBe(false);
    expect(entityTypes.has('client')).toBe(false);
    expect(entityTypes.has('task')).toBe(false);

    expect(
      edges.some(
        (e) =>
          e.relationshipType === 'contains_department' &&
          e.source === `agency:${agencyAId.toString()}` &&
          e.target === `department:${deptEngId}`
      )
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.relationshipType === 'contains_team' &&
          e.source === `department:${deptEngId}` &&
          e.target === `team:${teamBeId}`
      )
    ).toBe(true);

    const emptyRes = await request(app)
      .get('/api/v1/graph/organization/overview')
      .set('Authorization', `Bearer ${emptyAdmin.token}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.data.nodes.map((n) => n.entityType)).toEqual(['agency']);
    expect(emptyRes.body.data.edges).toEqual([]);
  });

  test('department expansion returns contained teams cleanly within agency', async () => {
    const res = await request(app)
      .get(`/api/v1/graph/organization/departments/${deptEngId}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(res.status).toBe(200);
    const nodeIds = res.body.data.nodes.map((n) => n.id);
    expect(nodeIds).toContain(`department:${deptEngId}`);
    expect(nodeIds).toContain(`team:${teamBeId}`);
    expect(nodeIds).toContain(`team:${teamFeId}`);
    expect(nodeIds).not.toContain(`team:${teamSeoId}`);
    expect(
      res.body.data.edges.every((e) => e.relationshipType === 'contains_team')
    ).toBe(true);
  });

  test('team expansion returns distinct members/managers and excludes suspended and removed memberships', async () => {
    const res = await request(app)
      .get(`/api/v1/graph/organization/teams/${teamBeId}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(res.status).toBe(200);
    const { nodes, edges } = res.body.data;
    const nodeIds = nodes.map((n) => n.id);
    expect(new Set(nodeIds).size).toBe(nodeIds.length);
    expect(nodeIds).toContain(`employee:${leadMgrA.user.id}`);
    expect(nodeIds).toContain(`employee:${multiDevA.user.id}`);
    expect(nodeIds).not.toContain(`employee:${suspendedEmpA.id}`);
    expect(nodeIds).not.toContain(`employee:${removedMemberEmpA.id}`);

    expect(
      edges.some(
        (e) =>
          e.relationshipType === 'manages_team' &&
          e.source === `employee:${leadMgrA.user.id}` &&
          e.target === `team:${teamBeId}`
      )
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.relationshipType === 'belongs_to_team' &&
          e.source === `employee:${multiDevA.user.id}` &&
          e.target === `team:${teamBeId}`
      )
    ).toBe(true);
  });

  test('employee expansion supports multiple teams, multiple managed teams, reporting relationships, without duplicates', async () => {
    const devExp = await request(app)
      .get(`/api/v1/graph/organization/employees/${multiDevA.user.id}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(devExp.status).toBe(200);
    const devIds = devExp.body.data.nodes.map((n) => n.id);
    expect(new Set(devIds).size).toBe(devIds.length);
    expect(devIds).toContain(`team:${teamBeId}`);
    expect(devIds).toContain(`team:${teamFeId}`);
    expect(devIds).toContain(`employee:${leadMgrA.user.id}`);

    expect(
      devExp.body.data.edges.some(
        (e) =>
          e.relationshipType === 'reports_to' &&
          e.source === `employee:${multiDevA.user.id}` &&
          e.target === `employee:${leadMgrA.user.id}`
      )
    ).toBe(true);
    expect(
      devExp.body.data.edges.filter((e) => e.relationshipType === 'belongs_to_team')
        .length
    ).toBe(2);

    const leadExp = await request(app)
      .get(`/api/v1/graph/organization/employees/${leadMgrA.user.id}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(leadExp.status).toBe(200);
    expect(
      leadExp.body.data.edges.filter((e) => e.relationshipType === 'manages_team')
        .length
    ).toBe(2);
    expect(
      leadExp.body.data.edges.some(
        (e) =>
          e.relationshipType === 'reports_to' &&
          e.source === `employee:${leadMgrA.user.id}` &&
          e.target === `employee:${adminA.user.id}`
      )
    ).toBe(true);
    expect(
      leadExp.body.data.edges.some(
        (e) =>
          e.relationshipType === 'reports_to' &&
          e.source === `employee:${multiDevA.user.id}` &&
          e.target === `employee:${leadMgrA.user.id}`
      )
    ).toBe(true);
  });

  test('entity-specific details return authorized org metadata and respect role restrictions', async () => {
    const empDetail = await request(app)
      .get(`/api/v1/graph/nodes/employee:${multiDevA.user.id}/details`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(empDetail.status).toBe(200);
    expect(empDetail.body.data.details.jobTitle).toBe('Staff Fullstack Engineer');
    expect(empDetail.body.data.details.teams.length).toBe(2);
    expect(empDetail.body.data.details.reportingManager?.name).toBe(
      'Engineering Lead'
    );

    const selfAgencyDetail = await request(app)
      .get(`/api/v1/graph/nodes/agency:${agencyAId.toString()}/details`)
      .set('Authorization', `Bearer ${seoEmpA.token}`);
    expect(selfAgencyDetail.status).toBe(200);
    expect(selfAgencyDetail.body.data.details.departmentCount).toBe(1);
    expect(selfAgencyDetail.body.data.details.teamCount).toBe(1);

    const leadSeenBySeo = await request(app)
      .get(`/api/v1/graph/organization/employees/${leadMgrA.user.id}/expand`)
      .set('Authorization', `Bearer ${seoEmpA.token}`);
    expect(leadSeenBySeo.status).toBe(403);
  });

  test('enforces search/filter authorization, limits, and cross-agency isolation', async () => {
    const empRoleFilter = await request(app)
      .get('/api/v1/graph/organization/overview?role=ADMIN')
      .set('Authorization', `Bearer ${multiDevA.token}`);
    expect(empRoleFilter.status).toBe(403);

    const jobSearch = await request(app)
      .get('/api/v1/graph/organization/overview?job_title=Staff')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(jobSearch.status).toBe(200);
    expect(
      jobSearch.body.data.nodes.map((n) => n.id)
    ).toContain(`employee:${multiDevA.user.id}`);

    const limited = await request(app)
      .get('/api/v1/graph/organization/overview?max_nodes=2&max_edges=1')
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(limited.status).toBe(200);
    expect(limited.body.data.nodes.length).toBeLessThanOrEqual(2);
    expect(limited.body.data.edges.length).toBeLessThanOrEqual(1);
    expect(limited.body.data.meta.truncated).toBe(true);

    const crossDept = await request(app)
      .get(`/api/v1/graph/organization/departments/${deptBId}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossDept.status).toBe(404);

    const crossTeam = await request(app)
      .get(`/api/v1/graph/organization/teams/${teamBId}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossTeam.status).toBe(404);

    const crossEmp = await request(app)
      .get(`/api/v1/graph/organization/employees/${adminB.user.id}/expand`)
      .set('Authorization', `Bearer ${adminA.token}`);
    expect(crossEmp.status).toBe(404);
  });
});
