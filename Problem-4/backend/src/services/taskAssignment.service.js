import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
} from '../config/permissions.js';
import {
  buildAccessibleClientsWhere,
  resolveClientAccess,
} from './clientPolicy.service.js';
import { recordActivity, recordActivityBatch } from './activity.service.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

const buildAccessibleTasksWhere = (agencyId, actor = null) => {
  const baseWhere = {
    agency_id: agencyId,
    clients: {
      archived_at: null,
    },
  };

  if (actor?.role === ROLES.EMPLOYEE) {
    return {
      ...baseWhere,
      clients: buildAccessibleClientsWhere(agencyId, actor),
      OR: [
        { assigned_to: actor.userId },
        {
          task_team_assignments: {
            some: {
              agency_id: agencyId,
              status: 'ACTIVE',
              teams: {
                status: 'ACTIVE',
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
              },
            },
          },
        },
      ],
    };
  }

  return baseWhere;
};

const canActorViewTask = async (agencyId, task, actor = null, tx = prisma) => {
  if (!actor || actor.role !== ROLES.EMPLOYEE) {
    return true;
  }

  await resolveClientAccess(agencyId, task.client_id, actor, {
    tx,
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  if (task.assigned_to === actor.userId) {
    return true;
  }

  const teamLink = await tx.task_team_assignments.findFirst({
    where: {
      agency_id: agencyId,
      task_id: task.id,
      status: 'ACTIVE',
      teams: {
        status: 'ACTIVE',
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
      },
    },
    select: { id: true },
  });

  return Boolean(teamLink);
};

const getManagedTeamIds = async (agencyId, userId, tx = prisma) => {
  const rows = await tx.team_managers.findMany({
    where: {
      agency_id: agencyId,
      user_id: userId,
      teams: { status: 'ACTIVE' },
    },
    select: { team_id: true },
  });
  return new Set(rows.map((r) => r.team_id.toString()));
};

const assertCanCreateOrMutateClientTasks = async (
  agencyId,
  clientId,
  actor = null,
  { tx = prisma, teamIds = [] } = {}
) => {
  const resolved = await resolveClientAccess(agencyId, clientId, actor, {
    tx,
    requiredLevel: CLIENT_ACCESS_LEVELS.EDIT,
  });

  if (actor?.role === ROLES.EMPLOYEE) {
    if (teamIds.length === 0) {
      throw createHttpError(
        403,
        'Employees can only create tasks when managing an assigned team'
      );
    }
    const managedSet = await getManagedTeamIds(agencyId, actor.userId, tx);
    for (const tid of teamIds) {
      if (!managedSet.has(BigInt(tid).toString())) {
        throw createHttpError(
          403,
          'You can only create and assign tasks for teams you manage'
        );
      }
    }
  }

  return resolved;
};

const assertCanAssignTeam = async (agencyId, teamId, actor = null, tx = prisma) => {
  const team = await tx.teams.findFirst({
    where: {
      id: teamId,
      agency_id: agencyId,
    },
    include: {
      departments: {
        select: { id: true, name: true },
      },
    },
  });

  if (!team) {
    throw createHttpError(404, 'Team not found in this agency');
  }

  if (team.status !== 'ACTIVE') {
    throw createHttpError(400, 'Cannot assign an inactive team to a task');
  }

  if (!actor || actor.role === ROLES.ADMIN) {
    return team;
  }

  if (actor.role === ROLES.VIEWER) {
    throw createHttpError(403, 'Viewers cannot manage task team assignments');
  }

  const isTeamManager = await tx.team_managers.findFirst({
    where: {
      agency_id: agencyId,
      team_id: teamId,
      user_id: actor.userId,
    },
    select: { id: true },
  });

  if (!isTeamManager) {
    throw createHttpError(
      403,
      'You can only assign tasks to teams you manage'
    );
  }

  return team;
};

const assertCanManageIndividualAssignment = async (
  agencyId,
  clientId,
  taskId,
  targetAssigneeId,
  actor = null,
  { tx = prisma, pendingTeamIds = null } = {}
) => {
  if (actor?.role === ROLES.VIEWER) {
    throw createHttpError(403, 'Viewers cannot modify task assignments');
  }

  await resolveClientAccess(agencyId, clientId, actor, {
    tx,
    requiredLevel: CLIENT_ACCESS_LEVELS.EDIT,
    archivedAsBadRequest: true,
  });

  if (targetAssigneeId !== undefined && targetAssigneeId !== null) {
    const assigneeId = BigInt(targetAssigneeId);
    const membership = await tx.agency_memberships.findUnique({
      where: {
        user_id_agency_id: {
          user_id: assigneeId,
          agency_id: agencyId,
        },
      },
    });
    if (!membership) {
      throw createHttpError(404, 'Assigned user not found in this agency');
    }
    if (membership.status !== MEMBERSHIP_STATUSES.ACTIVE) {
      throw createHttpError(
        400,
        'Cannot assign task to an inactive or suspended user'
      );
    }
  }

  if (!actor || actor.role === ROLES.ADMIN || actor.role === ROLES.MANAGER) {
    return;
  }

  const managedSet = await getManagedTeamIds(agencyId, actor.userId, tx);
  if (managedSet.size === 0) {
    throw createHttpError(
      403,
      'Only agency administrators, managers, or team managers can assign tasks'
    );
  }

  const activeTaskTeamRows = pendingTeamIds
    ? pendingTeamIds.map((id) => ({ team_id: BigInt(id) }))
    : await tx.task_team_assignments.findMany({
        where: {
          agency_id: agencyId,
          task_id: taskId,
          status: 'ACTIVE',
          teams: { status: 'ACTIVE' },
        },
        select: { team_id: true },
      });

  const matchingManagedTeamIds = activeTaskTeamRows
    .map((r) => r.team_id)
    .filter((tid) => managedSet.has(tid.toString()));

  if (matchingManagedTeamIds.length === 0) {
    throw createHttpError(
      403,
      'You can only manage task assignments for teams you manage'
    );
  }

  if (targetAssigneeId !== undefined && targetAssigneeId !== null) {
    const targetId = BigInt(targetAssigneeId);
    const [memberMatch, managerMatch] = await Promise.all([
      tx.team_memberships.findFirst({
        where: {
          agency_id: agencyId,
          team_id: { in: matchingManagedTeamIds },
          user_id: targetId,
          status: MEMBERSHIP_STATUSES.ACTIVE,
        },
        select: { id: true },
      }),
      tx.team_managers.findFirst({
        where: {
          agency_id: agencyId,
          team_id: { in: matchingManagedTeamIds },
          user_id: targetId,
        },
        select: { id: true },
      }),
    ]);

    if (!memberMatch && !managerMatch) {
      throw createHttpError(
        403,
        'Team managers can only assign users belonging to their managed task team'
      );
    }
  }
};

const hydrateTaskTeamsMap = async (agencyId, taskIds, tx = prisma) => {
  if (!taskIds || taskIds.length === 0) return new Map();

  const rows = await tx.task_team_assignments.findMany({
    where: {
      agency_id: agencyId,
      task_id: { in: taskIds },
      status: 'ACTIVE',
    },
    include: {
      teams: {
        select: {
          id: true,
          name: true,
          status: true,
          departments: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
    orderBy: [{ assigned_at: 'asc' }, { id: 'asc' }],
  });

  const map = new Map();
  for (const row of rows) {
    const tid = row.task_id.toString();
    if (!map.has(tid)) map.set(tid, []);
    map.get(tid).push({
      id: row.teams.id.toString(),
      name: row.teams.name,
      status: row.teams.status,
      department: row.teams.departments
        ? {
            id: row.teams.departments.id.toString(),
            name: row.teams.departments.name,
          }
        : null,
    });
  }
  return map;
};

const hydrateTaskUsersMap = async (agencyId, userIds, tx = prisma) => {
  const unique = [];
  const seen = new Set();
  for (const id of userIds) {
    if (!id) continue;
    const key = id.toString();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(BigInt(id));
    }
  }
  if (unique.length === 0) return new Map();

  const rows = await tx.users.findMany({
    where: {
      agency_id: agencyId,
      id: { in: unique },
    },
    select: {
      id: true,
      name: true,
      email: true,
      agency_memberships: {
        select: {
          role: true,
          job_title: true,
        },
      },
    },
  });

  return new Map(
    rows.map((u) => [
      u.id.toString(),
      {
        id: u.id.toString(),
        name: u.name,
        email: u.email,
        role: u.agency_memberships?.role || null,
        job_title: u.agency_memberships?.job_title || null,
      },
    ])
  );
};

const listTaskTeams = async (agencyId, taskId, actor = null) => {
  const task = await prisma.tasks.findFirst({
    where: { id: taskId, agency_id: agencyId },
    include: { clients: { select: { archived_at: true } } },
  });
  if (!task || task.clients?.archived_at) {
    throw createHttpError(404, 'Task not found');
  }

  const allowed = await canActorViewTask(agencyId, task, actor);
  if (!allowed) {
    throw createHttpError(403, 'You do not have access to this task');
  }

  const map = await hydrateTaskTeamsMap(agencyId, [taskId]);
  return map.get(taskId.toString()) || [];
};

const syncTaskTeamIdsInTx = async (
  tx,
  {
    agencyId,
    taskId,
    clientId,
    taskTitle,
    desiredTeamIds,
    actor = null,
    isCreate = false,
  }
) => {
  if (!Array.isArray(desiredTeamIds)) {
    return [];
  }

  const normalizedDesired = [];
  const seen = new Set();
  for (const rawId of desiredTeamIds) {
    const str = BigInt(rawId).toString();
    if (!seen.has(str)) {
      seen.add(str);
      normalizedDesired.push(BigInt(rawId));
    }
  }

  const currentRows = await tx.task_team_assignments.findMany({
    where: {
      agency_id: agencyId,
      task_id: taskId,
    },
    include: {
      teams: {
        select: { id: true, name: true, status: true },
      },
    },
  });

  const currentByTeamId = new Map(
    currentRows.map((r) => [r.team_id.toString(), r])
  );
  const desiredSet = new Set(normalizedDesired.map((id) => id.toString()));
  const now = new Date();
  const activities = [];

  for (const tid of normalizedDesired) {
    const key = tid.toString();
    const existing = currentByTeamId.get(key);
    if (!existing || existing.status !== 'ACTIVE') {
      const team = await assertCanAssignTeam(agencyId, tid, actor, tx);
      if (existing) {
        await tx.task_team_assignments.update({
          where: { id: existing.id },
          data: {
            status: 'ACTIVE',
            assigned_by: actor?.userId || null,
            assigned_at: now,
            removed_at: null,
            updated_at: now,
          },
        });
      } else {
        await tx.task_team_assignments.create({
          data: {
            agency_id: agencyId,
            task_id: taskId,
            team_id: tid,
            assigned_by: actor?.userId || null,
            status: 'ACTIVE',
          },
        });
      }

      activities.push({
        clientId,
        action: 'TASK_TEAM_ASSIGNED',
        category: 'task',
        entityType: 'task',
        entityId: taskId,
        description: `Assigned task "${taskTitle}" to team "${team.name}"`,
        metadata: {
          taskTitle,
          teamId: key,
          teamName: team.name,
          isCreate,
        },
      });
    }
  }

  if (!isCreate) {
    for (const row of currentRows) {
      const key = row.team_id.toString();
      if (row.status === 'ACTIVE' && !desiredSet.has(key)) {
        await assertCanAssignTeam(agencyId, row.team_id, actor, tx);
        await tx.task_team_assignments.update({
          where: { id: row.id },
          data: {
            status: 'REMOVED',
            removed_at: now,
            updated_at: now,
          },
        });
        activities.push({
          clientId,
          action: 'TASK_TEAM_REMOVED',
          category: 'task',
          entityType: 'task',
          entityId: taskId,
          description: `Removed team "${row.teams.name}" from task "${taskTitle}"`,
          metadata: {
            taskTitle,
            teamId: key,
            teamName: row.teams.name,
          },
        });
      }
    }
  }

  if (activities.length > 0) {
    await recordActivityBatch(tx, agencyId, actor, activities);
  }

  return hydrateTaskTeamsMap(agencyId, [taskId], tx).then(
    (m) => m.get(taskId.toString()) || []
  );
};

const assignTeamToTask = async (
  agencyId,
  taskId,
  teamId,
  actor = null,
  context = {}
) => {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${taskId} AND agency_id = ${agencyId} FOR UPDATE`;

    const task = await tx.tasks.findFirst({
      where: { id: taskId, agency_id: agencyId },
      include: { clients: { select: { archived_at: true } } },
    });

    if (!task) {
      throw createHttpError(404, 'Task not found');
    }
    if (task.clients?.archived_at) {
      throw createHttpError(400, 'Cannot modify tasks of an archived client');
    }

    await resolveClientAccess(agencyId, task.client_id, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.EDIT,
      archivedAsBadRequest: true,
    });

    const team = await assertCanAssignTeam(agencyId, teamId, actor, tx);

    const existing = await tx.task_team_assignments.findUnique({
      where: {
        task_id_team_id: {
          task_id: taskId,
          team_id: teamId,
        },
      },
    });

    if (existing && existing.status === 'ACTIVE') {
      throw createHttpError(409, 'Team is already assigned to this task');
    }

    const now = new Date();
    if (existing) {
      await tx.task_team_assignments.update({
        where: { id: existing.id },
        data: {
          status: 'ACTIVE',
          assigned_by: actor?.userId || null,
          assigned_at: now,
          removed_at: null,
          updated_at: now,
        },
      });
    } else {
      await tx.task_team_assignments.create({
        data: {
          agency_id: agencyId,
          task_id: taskId,
          team_id: teamId,
          assigned_by: actor?.userId || null,
          status: 'ACTIVE',
        },
      });
    }

    await recordActivity(tx, {
      agencyId,
      clientId: task.client_id,
      actor,
      action: 'TASK_TEAM_ASSIGNED',
      category: 'task',
      entityType: 'task',
      entityId: taskId,
      description: `Assigned task "${task.title}" to team "${team.name}"`,
      metadata: {
        taskTitle: task.title,
        teamId: teamId.toString(),
        teamName: team.name,
        assigneeId: task.assigned_to ? task.assigned_to.toString() : null,
      },
    });

    const map = await hydrateTaskTeamsMap(agencyId, [taskId], tx);
    return map.get(taskId.toString()) || [];
  });

  await logSecurityEvent({
    eventType: 'TASK_TEAM_ASSIGNED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      taskId: taskId.toString(),
      teamId: teamId.toString(),
    },
  });

  return result;
};

const removeTeamFromTask = async (
  agencyId,
  taskId,
  teamId,
  actor = null,
  context = {}
) => {
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${taskId} AND agency_id = ${agencyId} FOR UPDATE`;

    const task = await tx.tasks.findFirst({
      where: { id: taskId, agency_id: agencyId },
      include: { clients: { select: { archived_at: true } } },
    });

    if (!task) {
      throw createHttpError(404, 'Task not found');
    }
    if (task.clients?.archived_at) {
      throw createHttpError(400, 'Cannot modify tasks of an archived client');
    }

    await resolveClientAccess(agencyId, task.client_id, actor, {
      tx,
      requiredLevel: CLIENT_ACCESS_LEVELS.EDIT,
      archivedAsBadRequest: true,
    });

    const team = await tx.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true, name: true, status: true },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found in this agency');
    }

    if (actor && actor.role !== ROLES.ADMIN) {
      if (actor.role === ROLES.VIEWER) {
        throw createHttpError(403, 'Viewers cannot manage task team assignments');
      }
      const isTeamManager = await tx.team_managers.findFirst({
        where: {
          agency_id: agencyId,
          team_id: teamId,
          user_id: actor.userId,
        },
        select: { id: true },
      });
      if (!isTeamManager) {
        throw createHttpError(
          403,
          'You can only remove team assignments for teams you manage'
        );
      }
    }

    const existing = await tx.task_team_assignments.findFirst({
      where: {
        agency_id: agencyId,
        task_id: taskId,
        team_id: teamId,
      },
    });

    if (!existing || existing.status !== 'ACTIVE') {
      throw createHttpError(404, 'Team assignment not found for this task');
    }

    const now = new Date();
    await tx.task_team_assignments.update({
      where: { id: existing.id },
      data: {
        status: 'REMOVED',
        removed_at: now,
        updated_at: now,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId: task.client_id,
      actor,
      action: 'TASK_TEAM_REMOVED',
      category: 'task',
      entityType: 'task',
      entityId: taskId,
      description: `Removed team "${team.name}" from task "${task.title}"`,
      metadata: {
        taskTitle: task.title,
        teamId: teamId.toString(),
        teamName: team.name,
        assigneeId: task.assigned_to ? task.assigned_to.toString() : null,
      },
    });

    const map = await hydrateTaskTeamsMap(agencyId, [taskId], tx);
    return map.get(taskId.toString()) || [];
  });

  await logSecurityEvent({
    eventType: 'TASK_TEAM_REMOVED',
    agencyId,
    userId: actor?.userId || null,
    ipAddress: context.ipAddress,
    metadata: {
      taskId: taskId.toString(),
      teamId: teamId.toString(),
    },
  });

  return result;
};

const getTeamWorkload = async (agencyId, actor, { teamId } = {}) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const teamWhere = {
    agency_id: agencyId,
    status: 'ACTIVE',
    ...(teamId ? { id: BigInt(teamId) } : {}),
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
  };

  const teams = await prisma.teams.findMany({
    where: teamWhere,
    select: {
      id: true,
      name: true,
      departments: {
        select: { id: true, name: true },
      },
      _count: {
        select: {
          team_memberships: {
            where: {
              agency_id: agencyId,
              status: MEMBERSHIP_STATUSES.ACTIVE,
            },
          },
        },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  if (teamId && teams.length === 0) {
    const exists = await prisma.teams.findFirst({
      where: { id: BigInt(teamId), agency_id: agencyId },
      select: { id: true },
    });
    if (!exists) {
      throw createHttpError(404, 'Team not found in this agency');
    }
    throw createHttpError(403, 'You do not have access to this team workload');
  }

  const teamIds = teams.map((t) => t.id);
  const accessibleTasksWhere = buildAccessibleTasksWhere(agencyId, actor);

  const assignments =
    teamIds.length > 0
      ? await prisma.task_team_assignments.findMany({
          where: {
            agency_id: agencyId,
            team_id: { in: teamIds },
            status: 'ACTIVE',
            tasks: accessibleTasksWhere,
          },
          select: {
            team_id: true,
            tasks: {
              select: {
                id: true,
                status: true,
                due_date: true,
                assigned_to: true,
              },
            },
          },
        })
      : [];

  const statsMap = new Map(
    teams.map((t) => [
      t.id.toString(),
      {
        team_id: t.id.toString(),
        team_name: t.name,
        department: t.departments
          ? {
              id: t.departments.id.toString(),
              name: t.departments.name,
            }
          : null,
        active_member_count: t._count.team_memberships,
        total: 0,
        todo: 0,
        in_progress: 0,
        done: 0,
        overdue: 0,
        unassigned_tasks: 0,
      },
    ])
  );

  for (const row of assignments) {
    const bucket = statsMap.get(row.team_id.toString());
    if (!bucket || !row.tasks) continue;
    bucket.total += 1;
    if (row.tasks.status === 'todo') bucket.todo += 1;
    else if (row.tasks.status === 'in_progress') bucket.in_progress += 1;
    else if (row.tasks.status === 'done') bucket.done += 1;

    if (
      row.tasks.status !== 'done' &&
      row.tasks.due_date &&
      row.tasks.due_date < todayUtc
    ) {
      bucket.overdue += 1;
    }
    if (!row.tasks.assigned_to) {
      bucket.unassigned_tasks += 1;
    }
  }

  return Array.from(statsMap.values());
};

const getIndividualWorkload = async (
  agencyId,
  actor,
  { teamId, userId } = {}
) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  let allowedUserIds = null;

  if (isEmployee) {
    const managedTeamIds = await getManagedTeamIds(agencyId, actor.userId);
    const idSet = new Set([actor.userId.toString()]);

    if (teamId) {
      if (!managedTeamIds.has(BigInt(teamId).toString())) {
        throw createHttpError(
          403,
          'You can only view individual workload for teams you manage'
        );
      }
      const rows = await prisma.team_memberships.findMany({
        where: {
          agency_id: agencyId,
          team_id: BigInt(teamId),
          status: MEMBERSHIP_STATUSES.ACTIVE,
        },
        select: { user_id: true },
      });
      for (const r of rows) idSet.add(r.user_id.toString());
    } else if (managedTeamIds.size > 0) {
      const managedIds = Array.from(managedTeamIds).map((id) => BigInt(id));
      const rows = await prisma.team_memberships.findMany({
        where: {
          agency_id: agencyId,
          team_id: { in: managedIds },
          status: MEMBERSHIP_STATUSES.ACTIVE,
        },
        select: { user_id: true },
      });
      for (const r of rows) idSet.add(r.user_id.toString());
    }

    if (userId && !idSet.has(BigInt(userId).toString())) {
      throw createHttpError(403, 'You can only inspect your own workload');
    }

    allowedUserIds = Array.from(idSet).map((id) => BigInt(id));
  }

  let teamFilterUserIds = null;
  if (teamId) {
    const team = await prisma.teams.findFirst({
      where: { id: BigInt(teamId), agency_id: agencyId },
      select: { id: true },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found in this agency');
    }
    const members = await prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        team_id: BigInt(teamId),
        status: MEMBERSHIP_STATUSES.ACTIVE,
      },
      select: { user_id: true },
    });
    teamFilterUserIds = members.map((m) => m.user_id);
  }

  const membershipWhere = {
    agency_id: agencyId,
    status: MEMBERSHIP_STATUSES.ACTIVE,
    ...(userId ? { user_id: BigInt(userId) } : {}),
    ...(allowedUserIds ? { user_id: { in: allowedUserIds } } : {}),
  };

  if (teamFilterUserIds) {
    if (userId) {
      const inTeam = teamFilterUserIds.some(
        (id) => id.toString() === BigInt(userId).toString()
      );
      if (!inTeam) {
        return [];
      }
    } else if (allowedUserIds) {
      const allowedSet = new Set(allowedUserIds.map((id) => id.toString()));
      membershipWhere.user_id = {
        in: teamFilterUserIds.filter((id) => allowedSet.has(id.toString())),
      };
    } else {
      membershipWhere.user_id = { in: teamFilterUserIds };
    }
  }

  const members = await prisma.agency_memberships.findMany({
    where: membershipWhere,
    select: {
      user_id: true,
      role: true,
      job_title: true,
      users: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: [{ user_id: 'asc' }],
  });

  const memberIds = members.map((m) => m.user_id);
  const accessibleWhere = buildAccessibleTasksWhere(agencyId, actor);

  const tasks =
    memberIds.length > 0
      ? await prisma.tasks.findMany({
          where: {
            ...accessibleWhere,
            assigned_to: { in: memberIds },
            ...(teamId
              ? {
                  task_team_assignments: {
                    some: {
                      agency_id: agencyId,
                      team_id: BigInt(teamId),
                      status: 'ACTIVE',
                    },
                  },
                }
              : {}),
          },
          select: {
            id: true,
            assigned_to: true,
            status: true,
            due_date: true,
          },
        })
      : [];

  const bucketMap = new Map(
    members.map((m) => [
      m.user_id.toString(),
      {
        user_id: m.user_id.toString(),
        name: m.users.name,
        email: m.users.email,
        role: m.role,
        job_title: m.job_title || null,
        total: 0,
        todo: 0,
        in_progress: 0,
        done: 0,
        overdue: 0,
      },
    ])
  );

  for (const t of tasks) {
    if (!t.assigned_to) continue;
    const bucket = bucketMap.get(t.assigned_to.toString());
    if (!bucket) continue;
    bucket.total += 1;
    if (t.status === 'todo') bucket.todo += 1;
    else if (t.status === 'in_progress') bucket.in_progress += 1;
    else if (t.status === 'done') bucket.done += 1;

    if (t.status !== 'done' && t.due_date && t.due_date < todayUtc) {
      bucket.overdue += 1;
    }
  }

  return Array.from(bucketMap.values());
};

export {
  buildAccessibleTasksWhere,
  canActorViewTask,
  getManagedTeamIds,
  assertCanCreateOrMutateClientTasks,
  assertCanAssignTeam,
  assertCanManageIndividualAssignment,
  hydrateTaskTeamsMap,
  hydrateTaskUsersMap,
  listTaskTeams,
  syncTaskTeamIdsInTx,
  assignTeamToTask,
  removeTeamFromTask,
  getTeamWorkload,
  getIndividualWorkload,
};
