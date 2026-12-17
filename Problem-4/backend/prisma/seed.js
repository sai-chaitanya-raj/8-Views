import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../src/lib/prisma.js';

const BCRYPT_ROUNDS = 12;

const assertDevelopmentEnvironment = () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed when NODE_ENV=production');
  }
  const seedPassword = process.env.DEV_SEED_PASSWORD || '';
  if (
    seedPassword.length < 8 ||
    !/[A-Za-z]/.test(seedPassword) ||
    !/\d/.test(seedPassword)
  ) {
    throw new Error(
      'DEV_SEED_PASSWORD env var must be set (min 8 chars, at least 1 letter and 1 number)'
    );
  }
  return seedPassword;
};

const addDaysIso = (offsetDays) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const ensureAgency = async (name) => {
  const existing = await prisma.agencies.findFirst({
    where: { name },
    orderBy: { id: 'asc' },
  });
  if (existing) {
    return { record: existing, created: false };
  }
  const created = await prisma.agencies.create({ data: { name } });
  return { record: created, created: true };
};

const ensureVerifiedUser = async (agencyId, { name, email, role }, passwordHash) => {
  const existing = await prisma.users.findUnique({
    where: {
      agency_id_email: {
        agency_id: agencyId,
        email,
      },
    },
  });

  if (existing) {
    await prisma.agency_memberships.upsert({
      where: {
        user_id_agency_id: {
          user_id: existing.id,
          agency_id: agencyId,
        },
      },
      update: {},
      create: {
        user_id: existing.id,
        agency_id: agencyId,
        role: existing.role,
        status: 'ACTIVE',
      },
    });
    return { record: existing, created: false };
  }

  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.users.create({
      data: {
        agency_id: agencyId,
        name,
        email,
        password_hash: passwordHash,
        role,
        email_verified: true,
        email_verified_at: now,
      },
    });
    await tx.agency_memberships.create({
      data: {
        user_id: user.id,
        agency_id: agencyId,
        role,
        status: 'ACTIVE',
      },
    });
    return user;
  });

  return { record: created, created: true };
};

const ensureClient = async (agencyId, { name, email, phone, status }) => {
  const existing = await prisma.clients.findFirst({
    where: {
      agency_id: agencyId,
      name,
      archived_at: null,
    },
  });
  if (existing) {
    return { record: existing, created: false };
  }
  const created = await prisma.clients.create({
    data: {
      agency_id: agencyId,
      name,
      email,
      phone,
      status,
    },
  });
  return { record: created, created: true };
};

const ensureTask = async (
  agencyId,
  clientId,
  createdById,
  assignedToId,
  { title, description, status, priority, dueDateIso }
) => {
  const existing = await prisma.tasks.findFirst({
    where: {
      agency_id: agencyId,
      client_id: clientId,
      title,
    },
  });
  if (existing) {
    return { record: existing, created: false };
  }
  const created = await prisma.tasks.create({
    data: {
      agency_id: agencyId,
      client_id: clientId,
      created_by: createdById,
      assigned_to: assignedToId,
      title,
      description,
      status,
      priority,
      due_date: dueDateIso ? new Date(`${dueDateIso}T00:00:00.000Z`) : null,
    },
  });
  return { record: created, created: true };
};

const ensureDependency = async (agencyId, taskId, dependsOnTaskId) => {
  const existing = await prisma.task_dependencies.findUnique({
    where: {
      task_id_depends_on_task_id: {
        task_id: taskId,
        depends_on_task_id: dependsOnTaskId,
      },
    },
  });
  if (existing) return false;
  await prisma.task_dependencies.create({
    data: {
      agency_id: agencyId,
      task_id: taskId,
      depends_on_task_id: dependsOnTaskId,
    },
  });
  return true;
};

const main = async () => {
  const rawPassword = assertDevelopmentEnvironment();
  const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_ROUNDS);

  const agencyARes = await ensureAgency('Kanban Alpha Agency');
  const agencyBRes = await ensureAgency('Kanban Beta Agency');
  const agencyA = agencyARes.record;
  const agencyB = agencyBRes.record;

  const alphaUsersSpec = [
    { name: 'Alice Admin', email: 'alice.admin@kanban-alpha.local', role: 'ADMIN' },
    { name: 'Marcus Manager', email: 'marcus.manager@kanban-alpha.local', role: 'MANAGER' },
    { name: 'Elena Employee', email: 'elena.dev@kanban-alpha.local', role: 'EMPLOYEE' },
    { name: 'Evan Employee', email: 'evan.qa@kanban-alpha.local', role: 'EMPLOYEE' },
    { name: 'Victor Viewer', email: 'victor.viewer@kanban-alpha.local', role: 'VIEWER' },
  ];

  const betaUsersSpec = [
    { name: 'Bianca Admin', email: 'bianca.admin@kanban-beta.local', role: 'ADMIN' },
    { name: 'Bruno Employee', email: 'bruno.dev@kanban-beta.local', role: 'EMPLOYEE' },
  ];

  const alphaUsers = {};
  const userReport = [];

  for (const spec of alphaUsersSpec) {
    const res = await ensureVerifiedUser(agencyA.id, spec, passwordHash);
    alphaUsers[spec.email] = res.record;
    userReport.push({
      agency: agencyA.name,
      name: res.record.name,
      email: res.record.email,
      role: spec.role,
      action: res.created ? 'created' : 'reused',
    });
  }

  const betaUsers = {};
  for (const spec of betaUsersSpec) {
    const res = await ensureVerifiedUser(agencyB.id, spec, passwordHash);
    betaUsers[spec.email] = res.record;
    userReport.push({
      agency: agencyB.name,
      name: res.record.name,
      email: res.record.email,
      role: spec.role,
      action: res.created ? 'created' : 'reused',
    });
  }

  const alphaClientsSpec = [
    {
      name: 'Northstar Retail',
      email: 'ops@northstar-retail.local',
      phone: '9876543210',
      status: 'active',
    },
    {
      name: 'Summit Health',
      email: 'team@summit-health.local',
      phone: '9876543211',
      status: 'active',
    },
    {
      name: 'Apex Logistics',
      email: 'dispatch@apex-logistics.local',
      phone: '9876543212',
      status: 'paused',
    },
  ];

  const alphaClients = {};
  const clientReport = [];

  for (const spec of alphaClientsSpec) {
    const res = await ensureClient(agencyA.id, spec);
    alphaClients[spec.name] = res.record;
    clientReport.push({
      agency: agencyA.name,
      name: res.record.name,
      status: res.record.status,
      action: res.created ? 'created' : 'reused',
    });
  }

  const betaClientRes = await ensureClient(agencyB.id, {
    name: 'Beta Cloud Systems',
    email: 'cloud@beta-systems.local',
    phone: '9876543299',
    status: 'active',
  });
  clientReport.push({
    agency: agencyB.name,
    name: betaClientRes.record.name,
    status: betaClientRes.record.status,
    action: betaClientRes.created ? 'created' : 'reused',
  });

  const adminA = alphaUsers['alice.admin@kanban-alpha.local'];
  const managerA = alphaUsers['marcus.manager@kanban-alpha.local'];
  const emp1 = alphaUsers['elena.dev@kanban-alpha.local'];
  const emp2 = alphaUsers['evan.qa@kanban-alpha.local'];

  const alphaTasksSpec = [
    {
      clientName: 'Northstar Retail',
      assignee: emp1,
      title: 'Launch Q1 Storefront Audit',
      description: 'Audit checkout conversion and Core Web Vitals metrics.',
      status: 'todo',
      priority: 'high',
      dueDateIso: addDaysIso(5),
    },
    {
      clientName: 'Summit Health',
      assignee: emp2,
      title: 'Configure Staging Alerts',
      description: 'Set up latency and 5xx thresholds for staging cluster.',
      status: 'todo',
      priority: 'medium',
      dueDateIso: addDaysIso(7),
    },
    {
      clientName: 'Apex Logistics',
      assignee: null,
      title: 'Draft Logistics Onboarding Guide',
      description: 'Prepare API key rotation checklist for external partner.',
      status: 'todo',
      priority: 'low',
      dueDateIso: null,
    },
    {
      clientName: 'Apex Logistics',
      assignee: emp1,
      title: 'Review Vendor Contracts',
      description: 'Confirm SLA uptime guarantees for customs EDI webhook.',
      status: 'todo',
      priority: 'medium',
      dueDateIso: addDaysIso(10),
    },
    {
      clientName: 'Northstar Retail',
      assignee: emp2,
      title: 'Deploy Storefront Hotfix',
      description: 'Depends on Launch Q1 Storefront Audit completion.',
      status: 'todo',
      priority: 'high',
      dueDateIso: addDaysIso(6),
    },
    {
      clientName: 'Summit Health',
      assignee: emp1,
      title: 'Migrate Patient Portal Auth',
      description: 'Overdue security migration for clinic SSO users.',
      status: 'in_progress',
      priority: 'high',
      dueDateIso: addDaysIso(-5),
    },
    {
      clientName: 'Apex Logistics',
      assignee: emp2,
      title: 'Optimize Warehouse API Queries',
      description: 'Reduce slow joins on shipment tracking endpoint.',
      status: 'in_progress',
      priority: 'medium',
      dueDateIso: addDaysIso(-2),
    },
    {
      clientName: 'Northstar Retail',
      assignee: emp1,
      title: 'Refresh Checkout Analytics',
      description: 'Verify funnel drop-off events in GA4 sandbox.',
      status: 'in_progress',
      priority: 'high',
      dueDateIso: addDaysIso(2),
    },
    {
      clientName: 'Summit Health',
      assignee: managerA,
      title: 'Prepare Security Review Deck',
      description: 'Compile RBAC audit slides for leadership review.',
      status: 'in_progress',
      priority: 'low',
      dueDateIso: addDaysIso(4),
    },
    {
      clientName: 'Northstar Retail',
      assignee: emp2,
      title: 'Baseline Load Test Report',
      description: 'Completed peak traffic simulation with 500 concurrent users.',
      status: 'done',
      priority: 'high',
      dueDateIso: addDaysIso(-8),
    },
    {
      clientName: 'Summit Health',
      assignee: emp1,
      title: 'HIPAA Data Mapping Signoff',
      description: 'Completed PII inventory across patient forms.',
      status: 'done',
      priority: 'medium',
      dueDateIso: addDaysIso(-4),
    },
    {
      clientName: 'Apex Logistics',
      assignee: emp1,
      title: 'EDI Customs Feed Validation',
      description: 'Verified schema compatibility for Q4 customs feed.',
      status: 'done',
      priority: 'low',
      dueDateIso: addDaysIso(-1),
    },
    {
      clientName: 'Northstar Retail',
      assignee: adminA,
      title: 'Initial DNS Cutover Checklist',
      description: 'Completed TLS certificate verification and TTL prep.',
      status: 'done',
      priority: 'medium',
      dueDateIso: null,
    },
  ];

  const alphaTasks = {};
  for (const spec of alphaTasksSpec) {
    const client = alphaClients[spec.clientName];
    const res = await ensureTask(
      agencyA.id,
      client.id,
      adminA.id,
      spec.assignee ? spec.assignee.id : null,
      spec
    );
    alphaTasks[spec.title] = res.record;
  }

  await ensureDependency(
    agencyA.id,
    alphaTasks['Deploy Storefront Hotfix'].id,
    alphaTasks['Launch Q1 Storefront Audit'].id
  );

  const adminB = betaUsers['bianca.admin@kanban-beta.local'];
  const empB = betaUsers['bruno.dev@kanban-beta.local'];

  const betaTasksSpec = [
    {
      assignee: empB,
      title: 'Beta Isolated Migration',
      description: 'Confidential Agency B task invisible to Agency A.',
      status: 'todo',
      priority: 'high',
      dueDateIso: addDaysIso(-3),
    },
    {
      assignee: adminB,
      title: 'Beta Executive Briefing',
      description: 'Confidential Agency B planning review.',
      status: 'in_progress',
      priority: 'medium',
      dueDateIso: addDaysIso(3),
    },
  ];

  for (const spec of betaTasksSpec) {
    await ensureTask(
      agencyB.id,
      betaClientRes.record.id,
      adminB.id,
      spec.assignee.id,
      spec
    );
  }

  const summary = {
    agencies: [
      { id: agencyA.id.toString(), name: agencyA.name, action: agencyARes.created ? 'created' : 'reused' },
      { id: agencyB.id.toString(), name: agencyB.name, action: agencyBRes.created ? 'created' : 'reused' },
    ],
    users: userReport,
    clients: clientReport,
    alphaTaskCountsByStatus: {
      todo: alphaTasksSpec.filter((t) => t.status === 'todo').length,
      in_progress: alphaTasksSpec.filter((t) => t.status === 'in_progress').length,
      done: alphaTasksSpec.filter((t) => t.status === 'done').length,
    },
    alphaOverdueIncomplete: alphaTasksSpec
      .filter((t) => t.status !== 'done' && t.dueDateIso && t.dueDateIso < addDaysIso(0))
      .map((t) => t.title),
  };

  console.log(JSON.stringify(summary, null, 2));
};

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
