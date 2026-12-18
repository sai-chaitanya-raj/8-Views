import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  PERMISSION_KEYS,
  hasPermission,
  CLIENT_ACCESS_LEVELS,
} from '../config/permissions.js';
import {
  buildAccessibleClientsWhere,
  resolveClientAccess,
} from './clientPolicy.service.js';
import {
  buildAccessibleTasksWhere,
  hydrateTaskTeamsMap,
} from './taskAssignment.service.js';

const CLIENT_FILTER_CAP = 50;
const RELATION_LOOKUP_CHUNK_SIZE = 2000;

const chunkIds = (ids, chunkSize = RELATION_LOOKUP_CHUNK_SIZE) => {
  const chunks = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize));
  }
  return chunks;
};

const hydrateTaskRelations = async (
  agencyId,
  scalarTasks,
  seedClients = [],
  seedMemberships = []
) => {
  if (scalarTasks.length === 0) {
    return [];
  }

  const clientMap = new Map();
  for (const client of seedClients) {
    clientMap.set(client.id.toString(), {
      id: client.id,
      name: client.name,
      status: client.status,
    });
  }

  const userMap = new Map();
  for (const membership of seedMemberships) {
    if (membership?.users) {
      userMap.set(membership.users.id.toString(), {
        id: membership.users.id,
        name: membership.users.name,
      });
    }
  }

  const missingClientIds = [];
  const seenMissingClients = new Set();
  const missingUserIds = [];
  const seenMissingUsers = new Set();

  for (const task of scalarTasks) {
    const clientKey = task.client_id.toString();
    if (!clientMap.has(clientKey) && !seenMissingClients.has(clientKey)) {
      seenMissingClients.add(clientKey);
      missingClientIds.push(task.client_id);
    }
    if (task.assigned_to) {
      const userKey = task.assigned_to.toString();
      if (!userMap.has(userKey) && !seenMissingUsers.has(userKey)) {
        seenMissingUsers.add(userKey);
        missingUserIds.push(task.assigned_to);
      }
    }
  }

  const lookupPromises = [];

  for (const idChunk of chunkIds(missingClientIds)) {
    lookupPromises.push(
      prisma.clients
        .findMany({
          where: {
            agency_id: agencyId,
            archived_at: null,
            id: { in: idChunk },
          },
          select: {
            id: true,
            name: true,
            status: true,
          },
        })
        .then((rows) => {
          for (const row of rows) {
            clientMap.set(row.id.toString(), row);
          }
        })
    );
  }

  for (const idChunk of chunkIds(missingUserIds)) {
    lookupPromises.push(
      prisma.users
        .findMany({
          where: {
            agency_id: agencyId,
            id: { in: idChunk },
          },
          select: {
            id: true,
            name: true,
          },
        })
        .then((rows) => {
          for (const row of rows) {
            userMap.set(row.id.toString(), row);
          }
        })
    );
  }

  const [_, teamsMap] = await Promise.all([
    lookupPromises.length > 0 ? Promise.all(lookupPromises) : Promise.resolve(),
    hydrateTaskTeamsMap(
      agencyId,
      scalarTasks.map((t) => t.id)
    ),
  ]);

  return scalarTasks.map((task) => ({
    ...task,
    clients: clientMap.get(task.client_id.toString()) || null,
    users_tasks_assigned_to_agency_idTousers: task.assigned_to
      ? userMap.get(task.assigned_to.toString()) || null
      : null,
    teams: teamsMap.get(task.id.toString()) || [],
  }));
};

const assertAuthorizedCalendarFilters = async (
  agencyId,
  actor,
  { assigneeId, clientId, teamId }
) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  if (teamId) {
    const team = await prisma.teams.findFirst({
      where: {
        id: BigInt(teamId),
        agency_id: agencyId,
      },
      select: { id: true },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }
    if (isEmployee) {
      const [memberRow, managerRow] = await Promise.all([
        prisma.team_memberships.findFirst({
          where: {
            agency_id: agencyId,
            team_id: BigInt(teamId),
            user_id: actor.userId,
            status: MEMBERSHIP_STATUSES.ACTIVE,
          },
          select: { id: true },
        }),
        prisma.team_managers.findFirst({
          where: {
            agency_id: agencyId,
            team_id: BigInt(teamId),
            user_id: actor.userId,
          },
          select: { id: true },
        }),
      ]);
      if (!memberRow && !managerRow) {
        throw createHttpError(
          403,
          'You can only filter calendar by teams you belong to'
        );
      }
    }
  }

  if (isEmployee) {
    if (assigneeId !== undefined && assigneeId !== actor.userId.toString()) {
      throw createHttpError(403, 'Employees can only view their own calendar');
    }
    if (clientId) {
      await resolveClientAccess(agencyId, BigInt(clientId), actor, {
        requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
      });
    }
    return;
  }

  const checks = [];
  if (assigneeId && assigneeId !== 'unassigned') {
    checks.push(
      prisma.agency_memberships
        .findUnique({
          where: {
            user_id_agency_id: {
              user_id: BigInt(assigneeId),
              agency_id: agencyId,
            },
          },
          select: { id: true },
        })
        .then((membership) => {
          if (!membership) {
            throw createHttpError(404, 'Assigned user not found in this agency');
          }
        })
    );
  }

  if (clientId) {
    checks.push(
      prisma.clients
        .findFirst({
          where: {
            id: BigInt(clientId),
            agency_id: agencyId,
            archived_at: null,
          },
          select: { id: true },
        })
        .then((client) => {
          if (!client) {
            throw createHttpError(404, 'Client not found');
          }
        })
    );
  }

  if (checks.length > 0) {
    await Promise.all(checks);
  }
};

const buildTaskFilterWhere = (
  agencyId,
  actor,
  { assigneeId, clientId, teamId, priority, status, search }
) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const where = {
    ...buildAccessibleTasksWhere(agencyId, actor),
  };

  if (!isEmployee) {
    if (assigneeId === 'unassigned') {
      where.assigned_to = null;
    } else if (assigneeId) {
      where.assigned_to = BigInt(assigneeId);
    }
  } else if (assigneeId === actor.userId?.toString()) {
    where.assigned_to = actor.userId;
  }

  if (clientId) {
    where.client_id = BigInt(clientId);
  }

  if (teamId) {
    where.task_team_assignments = {
      some: {
        agency_id: agencyId,
        team_id: BigInt(teamId),
        status: 'ACTIVE',
      },
    };
  }

  if (priority) {
    where.priority = priority;
  }

  if (status) {
    where.status = status;
  }

  if (search) {
    where.title = {
      contains: search,
      mode: 'insensitive',
    };
  }

  return where;
};

const getCalendarEvents = async (agencyId, actor, filters) => {
  await assertAuthorizedCalendarFilters(agencyId, actor, filters);

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const startUtc = new Date(`${filters.start}T00:00:00.000Z`);
  const endUtc = new Date(`${filters.end}T00:00:00.000Z`);

  const where = {
    ...buildTaskFilterWhere(agencyId, actor, filters),
    due_date: {
      gte: startUtc,
      lt: endUtc,
    },
  };

  const clientFilterWhere = buildAccessibleClientsWhere(agencyId, actor);

  const membershipWhere = isEmployee
    ? {
        agency_id: agencyId,
        user_id: actor.userId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
      }
    : {
        agency_id: agencyId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
      };

  const [scalarTasks, filterClients, totalClients, filterMemberships, filterTeams] =
    await Promise.all([
      prisma.tasks.findMany({
        where,
        select: {
          id: true,
          title: true,
          due_date: true,
          status: true,
          priority: true,
          client_id: true,
          assigned_to: true,
          updated_at: true,
        },
        orderBy: [{ due_date: 'asc' }, { id: 'desc' }],
      }),
      prisma.clients.findMany({
        where: clientFilterWhere,
        select: {
          id: true,
          name: true,
          status: true,
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: CLIENT_FILTER_CAP,
      }),
      prisma.clients.count({ where: clientFilterWhere }),
      prisma.agency_memberships.findMany({
        where: membershipWhere,
        select: {
          role: true,
          users: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: [{ user_id: 'asc' }],
      }),
      prisma.teams.findMany({
        where: {
          agency_id: agencyId,
          status: 'ACTIVE',
          ...(isEmployee
            ? {
                OR: [
                  {
                    team_memberships: {
                      some: {
                        agency_id: agencyId,
                        user_id: actor.userId,
                        status: MEMBERSHIP_STATUSES.ACTIVE,
                      },
                    },
                  },
                  {
                    team_managers: {
                      some: {
                        agency_id: agencyId,
                        user_id: actor.userId,
                      },
                    },
                  },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          departments: { select: { id: true, name: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    ]);

  const tasks = await hydrateTaskRelations(
    agencyId,
    scalarTasks,
    filterClients,
    filterMemberships
  );

  const now = new Date();
  const todayIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);

  let completedCount = 0;
  let activeCount = 0;
  let overdueCount = 0;
  const upcomingDeadlines = [];
  const workloadByUserId = new Map();

  for (const m of filterMemberships) {
    workloadByUserId.set(m.users.id.toString(), {
      id: m.users.id.toString(),
      name: m.users.name,
      role: m.role,
      total: 0,
      active: 0,
      completed: 0,
      overdue: 0,
    });
  }
  const unassignedBucket = {
    id: 'unassigned',
    name: 'Unassigned',
    role: null,
    total: 0,
    active: 0,
    completed: 0,
    overdue: 0,
  };

  for (const task of tasks) {
    const dueIso = task.due_date ? task.due_date.toISOString().slice(0, 10) : null;
    const isDone = task.status === 'done';
    const isOverdue = !isDone && Boolean(dueIso) && dueIso < todayIso;

    if (isDone) {
      completedCount += 1;
    } else {
      activeCount += 1;
      if (isOverdue) {
        overdueCount += 1;
      } else if (dueIso && upcomingDeadlines.length < 8) {
        upcomingDeadlines.push({
          id: task.id,
          title: task.title,
          due_date: dueIso,
          priority: task.priority,
          status: task.status,
          client: task.clients,
          assignee: task.users_tasks_assigned_to_agency_idTousers || null,
        });
      }
    }

    const bucketKey = task.assigned_to ? task.assigned_to.toString() : null;
    const bucket = bucketKey
      ? workloadByUserId.get(bucketKey) || {
          id: bucketKey,
          name:
            task.users_tasks_assigned_to_agency_idTousers?.name ||
            `User #${bucketKey}`,
          role: null,
          total: 0,
          active: 0,
          completed: 0,
          overdue: 0,
        }
      : unassignedBucket;

    bucket.total += 1;
    if (isDone) {
      bucket.completed += 1;
    } else {
      bucket.active += 1;
      if (isOverdue) {
        bucket.overdue += 1;
      }
    }

    if (bucketKey && !workloadByUserId.has(bucketKey)) {
      workloadByUserId.set(bucketKey, bucket);
    }
  }

  const workloadRows = Array.from(workloadByUserId.values());
  if (unassignedBucket.total > 0) {
    workloadRows.push(unassignedBucket);
  }

  return {
    tasks,
    meta: {
      start: filters.start,
      end: filters.end,
      total: tasks.length,
    },
    overview: {
      total: tasks.length,
      completed: completedCount,
      active: activeCount,
      overdue: overdueCount,
      upcomingDeadlines,
      employeeWorkload: workloadRows,
    },
    filterOptions: {
      clients: filterClients,
      clientsTotal: totalClients,
      clientsTruncated: totalClients > CLIENT_FILTER_CAP,
      assignees: filterMemberships.map((m) => ({
        id: m.users.id,
        name: m.users.name,
        role: m.role,
      })),
      teams: filterTeams.map((t) => ({
        id: t.id.toString(),
        name: t.name,
        department: t.departments
          ? {
              id: t.departments.id.toString(),
              name: t.departments.name,
            }
          : null,
      })),
    },
    permissions: {
      role: actor?.role,
      canCreate: hasPermission(actor?.role, PERMISSION_KEYS.TASK_CREATE),
      canReschedule: hasPermission(actor?.role, PERMISSION_KEYS.TASK_UPDATE_ALL),
      canUpdateStatusAny: hasPermission(
        actor?.role,
        PERMISSION_KEYS.TASK_UPDATE_ALL
      ),
      canUpdateStatusOwn: hasPermission(
        actor?.role,
        PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS
      ),
      canFilterByAssignee: !isEmployee,
    },
  };
};

const getUnscheduledTasks = async (agencyId, actor, filters = {}) => {
  await assertAuthorizedCalendarFilters(agencyId, actor, filters);

  const page = filters.page || 1;
  const limit = filters.limit || 10;
  const skip = (page - 1) * limit;

  const where = {
    ...buildTaskFilterWhere(agencyId, actor, filters),
    due_date: null,
  };

  const [tasks, total] = await Promise.all([
    prisma.tasks.findMany({
      where,
      select: {
        id: true,
        title: true,
        due_date: true,
        status: true,
        priority: true,
        client_id: true,
        assigned_to: true,
        updated_at: true,
        clients: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        users_tasks_assigned_to_agency_idTousers: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.tasks.count({ where }),
  ]);

  const unschedTeamsMap = await hydrateTaskTeamsMap(
    agencyId,
    tasks.map((t) => t.id)
  );

  const hydratedTasks = tasks.map((t) => ({
    ...t,
    teams: unschedTeamsMap.get(t.id.toString()) || [],
  }));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    tasks: hydratedTasks,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
};

export { getCalendarEvents, getUnscheduledTasks };
