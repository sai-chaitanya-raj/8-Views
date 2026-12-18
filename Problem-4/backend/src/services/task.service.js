import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { findActiveClientOrThrow } from './client.service.js';
import { recordActivity, recordActivityBatch } from './activity.service.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
} from '../config/permissions.js';
import { resolveClientAccess } from './clientPolicy.service.js';
import {
  buildAccessibleTasksWhere,
  canActorViewTask,
  assertCanCreateOrMutateClientTasks,
  assertCanManageIndividualAssignment,
  hydrateTaskTeamsMap,
  hydrateTaskUsersMap,
  syncTaskTeamIdsInTx,
} from './taskAssignment.service.js';

const formatUserNamesMap = async (tx, agencyId, userIds) => {
  const validIds = userIds.filter(Boolean);
  if (validIds.length === 0) return new Map();
  const rows = await tx.users.findMany({
    where: {
      agency_id: agencyId,
      id: { in: validIds },
    },
    select: { id: true, name: true },
  });
  return new Map(rows.map((u) => [u.id.toString(), u.name]));
};

const formatIsoDateOnly = (val) =>
  val ? val.toISOString().slice(0, 10) : null;

const toUtcDateOrNull = (dateStr) => {
  if (!dateStr) return null;
  return new Date(`${dateStr}T00:00:00.000Z`);
};

const findTaskOrThrow = async (
  agencyId,
  taskId,
  { tx = prisma, requireActiveClient = false } = {}
) => {
  const task = await tx.tasks.findFirst({
    where: {
      id: taskId,
      agency_id: agencyId,
    },
    include: {
      clients: {
        select: {
          archived_at: true,
        },
      },
    },
  });

  if (!task) {
    throw createHttpError(404, 'Task not found');
  }

  if (requireActiveClient && task.clients?.archived_at) {
    throw createHttpError(400, 'Cannot modify tasks of an archived client');
  }

  const { clients: _client, ...taskRecord } = task;
  return taskRecord;
};

const resolveAssigneeId = async (agencyId, assignedTo, tx = prisma) => {
  if (assignedTo === undefined) return undefined;
  if (assignedTo === null) return null;

  const assigneeId = BigInt(assignedTo);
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
    throw createHttpError(400, 'Cannot assign task to an inactive or suspended user');
  }

  return assigneeId;
};

const resolveCreatorId = async (agencyId, explicitUserId) => {
  if (explicitUserId) {
    return explicitUserId;
  }

  const defaultUser = await prisma.users.findFirst({
    where: { agency_id: agencyId },
    orderBy: { id: 'asc' },
    select: { id: true },
  });

  if (!defaultUser) {
    throw createHttpError(
      400,
      'No user found in this agency to attribute task creation'
    );
  }

  return defaultUser.id;
};

const assertPrerequisitesDone = async (
  agencyId,
  taskId,
  targetStatus,
  tx = prisma
) => {
  if (targetStatus !== 'in_progress' && targetStatus !== 'done') {
    return;
  }

  const dependencies = await tx.task_dependencies.findMany({
    where: {
      task_id: taskId,
      agency_id: agencyId,
    },
    include: {
      tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
        select: {
          id: true,
          title: true,
          status: true,
        },
      },
    },
  });

  const incomplete = dependencies
    .map((d) => d.tasks_task_dependencies_depends_on_task_id_agency_idTotasks)
    .filter((dep) => dep.status !== 'done');

  if (incomplete.length > 0) {
    const titles = incomplete.map((d) => `"${d.title}"`).join(', ');
    throw createHttpError(
      400,
      `Cannot mark task as ${targetStatus} until prerequisite task(s) are done: ${titles}`
    );
  }
};

const mapTaskWithDependencies = (task) => {
  const rawDeps =
    task.task_dependencies_task_dependencies_task_id_agency_idTotasks || [];
  const dependencies = rawDeps.map(
    (d) => d.tasks_task_dependencies_depends_on_task_id_agency_idTotasks
  );
  const {
    task_dependencies_task_dependencies_task_id_agency_idTotasks: _ignored,
    ...rest
  } = task;
  return {
    ...rest,
    dependencies,
  };
};

const hydrateTaskCollection = async (agencyId, rawTasks, tx = prisma) => {
  if (!rawTasks || rawTasks.length === 0) return [];
  const taskIds = rawTasks.map((t) => t.id);
  const userIds = [];
  for (const t of rawTasks) {
    if (t.assigned_to) userIds.push(t.assigned_to);
    if (t.created_by) userIds.push(t.created_by);
  }
  const [teamsMap, usersMap] = await Promise.all([
    hydrateTaskTeamsMap(agencyId, taskIds, tx),
    hydrateTaskUsersMap(agencyId, userIds, tx),
  ]);

  return rawTasks.map((task) => {
    const mapped = mapTaskWithDependencies(task);
    return {
      ...mapped,
      assignee: mapped.assigned_to
        ? usersMap.get(mapped.assigned_to.toString()) || null
        : null,
      creator: mapped.created_by
        ? usersMap.get(mapped.created_by.toString()) || null
        : null,
      teams: teamsMap.get(mapped.id.toString()) || [],
    };
  });
};

const getTasksByClient = async (
  agencyId,
  clientId,
  actor = null,
  filters = {}
) => {
  await findActiveClientOrThrow(agencyId, clientId, actor);

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const where = {
    ...buildAccessibleTasksWhere(agencyId, actor),
    client_id: clientId,
  };

  if (!isEmployee) {
    if (filters.assigned_to === 'unassigned') {
      where.assigned_to = null;
    } else if (filters.assigned_to) {
      where.assigned_to = BigInt(filters.assigned_to);
    }
  } else if (filters.assigned_to === actor.userId?.toString()) {
    where.assigned_to = actor.userId;
  }

  if (filters.team_id) {
    where.task_team_assignments = {
      some: {
        agency_id: agencyId,
        team_id: BigInt(filters.team_id),
        status: 'ACTIVE',
      },
    };
  }

  const tasks = await prisma.tasks.findMany({
    where,
    include: {
      task_dependencies_task_dependencies_task_id_agency_idTotasks: {
        include: {
          tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
            select: {
              id: true,
              title: true,
              status: true,
              due_date: true,
            },
          },
        },
      },
    },
    orderBy: [{ due_date: 'asc' }, { created_at: 'desc' }, { id: 'desc' }],
  });

  return hydrateTaskCollection(agencyId, tasks);
};

const listTasks = async (agencyId, actor = null, filters = {}) => {
  const {
    search,
    status,
    priority,
    assigned_to: assignedTo,
    client_id: clientId,
    team_id: teamId,
    page = 1,
    limit = 20,
  } = filters;

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  if (clientId) {
    await resolveClientAccess(agencyId, BigInt(clientId), actor, {
      requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
    });
  }

  const where = {
    ...buildAccessibleTasksWhere(agencyId, actor),
  };

  if (clientId) {
    where.client_id = BigInt(clientId);
  }

  if (!isEmployee) {
    if (assignedTo === 'unassigned') {
      where.assigned_to = null;
    } else if (assignedTo) {
      where.assigned_to = BigInt(assignedTo);
    }
  } else if (assignedTo === actor.userId?.toString()) {
    where.assigned_to = actor.userId;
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

  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (search) {
    where.title = {
      contains: search,
      mode: 'insensitive',
    };
  }

  const skip = (page - 1) * limit;

  const [rawTasks, total] = await Promise.all([
    prisma.tasks.findMany({
      where,
      include: {
        clients: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        task_dependencies_task_dependencies_task_id_agency_idTotasks: {
          include: {
            tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
              select: {
                id: true,
                title: true,
                status: true,
                due_date: true,
              },
            },
          },
        },
      },
      orderBy: [
        { due_date: { sort: 'asc', nulls: 'last' } },
        { created_at: 'desc' },
        { id: 'desc' },
      ],
      skip,
      take: limit,
    }),
    prisma.tasks.count({ where }),
  ]);

  const tasks = await hydrateTaskCollection(agencyId, rawTasks);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    tasks,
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

const getTaskById = async (agencyId, taskId, actor = null) => {
  const task = await prisma.tasks.findFirst({
    where: {
      id: taskId,
      agency_id: agencyId,
    },
    include: {
      clients: {
        select: {
          id: true,
          name: true,
          status: true,
          archived_at: true,
        },
      },
      task_dependencies_task_dependencies_task_id_agency_idTotasks: {
        include: {
          tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
            select: {
              id: true,
              title: true,
              status: true,
              due_date: true,
            },
          },
        },
      },
    },
  });

  if (!task || task.clients?.archived_at) {
    throw createHttpError(404, 'Task not found');
  }

  const allowed = await canActorViewTask(agencyId, task, actor);
  if (!allowed) {
    throw createHttpError(403, 'You do not have access to this task');
  }

  const [hydrated] = await hydrateTaskCollection(agencyId, [task]);
  return {
    ...hydrated,
    client: task.clients
      ? {
          id: task.clients.id,
          name: task.clients.name,
          status: task.clients.status,
        }
      : null,
  };
};

const createTask = async (
  agencyId,
  clientId,
  taskData,
  createdBy,
  actor = null
) => {
  const teamIds = Array.isArray(taskData.team_ids) ? taskData.team_ids : [];
  await assertCanCreateOrMutateClientTasks(agencyId, clientId, actor, {
    teamIds,
  });

  const [creatorId, assigneeId] = await Promise.all([
    resolveCreatorId(agencyId, createdBy),
    resolveAssigneeId(agencyId, taskData.assigned_to),
  ]);

  const effectiveActor = actor || (creatorId ? { userId: creatorId } : null);

  return prisma.$transaction(async (tx) => {
    if (
      (assigneeId !== undefined && assigneeId !== null) ||
      actor?.role === ROLES.EMPLOYEE
    ) {
      await assertCanManageIndividualAssignment(
        agencyId,
        clientId,
        null,
        assigneeId ?? null,
        actor,
        {
          tx,
          pendingTeamIds: teamIds,
        }
      );
    }

    const created = await tx.tasks.create({
      data: {
        agency_id: agencyId,
        client_id: clientId,
        created_by: creatorId,
        ...(assigneeId !== undefined && { assigned_to: assigneeId }),
        title: taskData.title,
        description: taskData.description || null,
        due_date: toUtcDateOrNull(taskData.due_date),
        status: taskData.status,
        ...(taskData.priority !== undefined && { priority: taskData.priority }),
      },
    });

    const assigneeNameMap = await formatUserNamesMap(tx, agencyId, [
      created.assigned_to,
    ]);
    const assigneeName = created.assigned_to
      ? assigneeNameMap.get(created.assigned_to.toString()) || 'Team Member'
      : null;

    const activityEntry = created.assigned_to
      ? {
          clientId,
          action: 'TASK_ASSIGNED',
          category: 'task',
          entityType: 'task',
          entityId: created.id,
          description: `Assigned task "${created.title}" to ${assigneeName}`,
          metadata: {
            taskTitle: created.title,
            status: created.status,
            priority: created.priority,
            dueDate: formatIsoDateOnly(created.due_date),
            previousAssignee: null,
            newAssignee: assigneeName,
            previousAssigneeId: null,
            assigneeId: created.assigned_to.toString(),
          },
        }
      : {
          clientId,
          action: 'TASK_ASSIGNED',
          category: 'task',
          entityType: 'task',
          entityId: created.id,
          description: `Assigned task "${created.title}" (Unassigned)`,
          metadata: {
            taskTitle: created.title,
            status: created.status,
            priority: created.priority,
            dueDate: formatIsoDateOnly(created.due_date),
            assigneeId: null,
          },
        };

    await recordActivityBatch(tx, agencyId, effectiveActor, [activityEntry]);

    if (teamIds.length > 0) {
      await syncTaskTeamIdsInTx(tx, {
        agencyId,
        taskId: created.id,
        clientId,
        taskTitle: created.title,
        desiredTeamIds: teamIds,
        actor: effectiveActor,
        isCreate: true,
      });
    }

    const [hydrated] = await hydrateTaskCollection(agencyId, [created], tx);
    return { ...hydrated, dependencies: [] };
  });
};

const updateTask = async (
  agencyId,
  taskId,
  taskData,
  actor = null,
  expectedUpdatedAt = null
) => {
  let parsedExpectedAt = null;
  if (expectedUpdatedAt) {
    parsedExpectedAt = new Date(expectedUpdatedAt);
    if (Number.isNaN(parsedExpectedAt.getTime())) {
      throw createHttpError(400, 'Invalid X-Expected-Updated-At timestamp');
    }
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${taskId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existingTask = await findTaskOrThrow(agencyId, taskId, {
      tx,
      requireActiveClient: true,
    });

    if (actor?.role === ROLES.VIEWER) {
      throw createHttpError(403, 'Viewers cannot modify tasks');
    }

    if (actor?.role === ROLES.EMPLOYEE) {
      const nonStatusFields = Object.keys(taskData).filter(
        (field) => field !== 'status'
      );
      if (nonStatusFields.length === 0) {
        if (existingTask.assigned_to !== actor.userId) {
          throw createHttpError(403, 'You can only update tasks assigned to you');
        }
      } else {
        const onlyAssignmentFields = nonStatusFields.every(
          (field) => field === 'assigned_to' || field === 'team_ids'
        );
        if (!onlyAssignmentFields) {
          throw createHttpError(403, 'Employees can only update task status');
        }
      }
    } else if (actor) {
      await resolveClientAccess(agencyId, existingTask.client_id, actor, {
        tx,
        requiredLevel: CLIENT_ACCESS_LEVELS.EDIT,
        archivedAsBadRequest: true,
      });
    }

    if (
      parsedExpectedAt &&
      existingTask.updated_at.toISOString() !== parsedExpectedAt.toISOString()
    ) {
      throw createHttpError(
        409,
        'Task was modified by another user. Refreshing view.'
      );
    }

    if (taskData.status !== undefined) {
      await assertPrerequisitesDone(agencyId, taskId, taskData.status, tx);
    }

    if (taskData.assigned_to !== undefined) {
      await assertCanManageIndividualAssignment(
        agencyId,
        existingTask.client_id,
        taskId,
        taskData.assigned_to,
        actor,
        {
          tx,
          pendingTeamIds: Array.isArray(taskData.team_ids)
            ? taskData.team_ids
            : null,
        }
      );
    }

    const assigneeId = await resolveAssigneeId(
      agencyId,
      taskData.assigned_to,
      tx
    );

    const data = {
      updated_at: new Date(),
    };

    if (taskData.title !== undefined) data.title = taskData.title;
    if (taskData.description !== undefined) {
      data.description = taskData.description || null;
    }
    if (taskData.due_date !== undefined) {
      data.due_date = toUtcDateOrNull(taskData.due_date);
    }
    if (assigneeId !== undefined) data.assigned_to = assigneeId;
    if (taskData.status !== undefined) data.status = taskData.status;
    if (taskData.priority !== undefined) data.priority = taskData.priority;

    const updated = await tx.tasks.update({
      where: { id_agency_id: { id: taskId, agency_id: agencyId } },
      data,
      include: {
        task_dependencies_task_dependencies_task_id_agency_idTotasks: {
          include: {
            tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
              select: {
                id: true,
                title: true,
                status: true,
                due_date: true,
              },
            },
          },
        },
      },
    });

    const activityEntries = [];
    const prevAssigneeStr = existingTask.assigned_to
      ? existingTask.assigned_to.toString()
      : null;
    const nextAssigneeStr = updated.assigned_to
      ? updated.assigned_to.toString()
      : null;

    if (assigneeId !== undefined && prevAssigneeStr !== nextAssigneeStr) {
      const nameMap = await formatUserNamesMap(tx, agencyId, [
        existingTask.assigned_to,
        updated.assigned_to,
      ]);
      const prevName = prevAssigneeStr ? nameMap.get(prevAssigneeStr) || 'User' : null;
      const nextName = nextAssigneeStr ? nameMap.get(nextAssigneeStr) || 'User' : 'Unassigned';
      const isInitialAssign = prevAssigneeStr === null && nextAssigneeStr !== null;
      const isUnassign = prevAssigneeStr !== null && nextAssigneeStr === null;

      let action = 'TASK_REASSIGNED';
      let description = `Reassigned task "${updated.title}" from ${prevName || 'Unassigned'} to ${nextName}`;
      if (isInitialAssign) {
        action = 'TASK_ASSIGNED';
        description = `Assigned task "${updated.title}" to ${nextName}`;
      } else if (isUnassign) {
        action = 'TASK_UNASSIGNED';
        description = `Removed assignee ${prevName || 'User'} from task "${updated.title}"`;
      }

      activityEntries.push({
        clientId: updated.client_id,
        action,
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description,
        metadata: {
          taskTitle: updated.title,
          previousAssignee: prevName || 'Unassigned',
          newAssignee: nextName,
          previousAssigneeId: prevAssigneeStr,
          assigneeId: nextAssigneeStr,
        },
      });
    }

    if (taskData.status !== undefined && taskData.status !== existingTask.status) {
      const isDone = updated.status === 'done';
      activityEntries.push({
        clientId: updated.client_id,
        action: isDone ? 'TASK_COMPLETED' : 'TASK_STATUS_CHANGED',
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description: isDone
          ? `Completed task "${updated.title}"`
          : `Changed status of "${updated.title}" from ${existingTask.status} to ${updated.status}`,
        metadata: {
          taskTitle: updated.title,
          previousStatus: existingTask.status,
          newStatus: updated.status,
          assigneeId: nextAssigneeStr,
        },
      });
    }

    if (
      taskData.priority !== undefined &&
      taskData.priority !== existingTask.priority
    ) {
      activityEntries.push({
        clientId: updated.client_id,
        action: 'TASK_PRIORITY_CHANGED',
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description: `Changed priority of "${updated.title}" from ${existingTask.priority} to ${updated.priority}`,
        metadata: {
          taskTitle: updated.title,
          previousPriority: existingTask.priority,
          newPriority: updated.priority,
          assigneeId: nextAssigneeStr,
        },
      });
    }

    const prevDue = formatIsoDateOnly(existingTask.due_date);
    const nextDue = formatIsoDateOnly(updated.due_date);
    if (taskData.due_date !== undefined && prevDue !== nextDue) {
      activityEntries.push({
        clientId: updated.client_id,
        action: 'TASK_DUE_DATE_CHANGED',
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description: `Updated deadline of "${updated.title}" from ${prevDue || 'none'} to ${nextDue || 'none'}`,
        metadata: {
          taskTitle: updated.title,
          previousDueDate: prevDue,
          newDueDate: nextDue,
          assigneeId: nextAssigneeStr,
        },
      });
    }

    const titleChanged =
      taskData.title !== undefined && taskData.title !== existingTask.title;
    const descChanged =
      taskData.description !== undefined &&
      (taskData.description || null) !== (existingTask.description || null);
    if (titleChanged || descChanged) {
      activityEntries.push({
        clientId: updated.client_id,
        action: 'TASK_UPDATED',
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description: `Updated task "${updated.title}"`,
        metadata: {
          taskTitle: updated.title,
          assigneeId: nextAssigneeStr,
        },
      });
    }

    await recordActivityBatch(tx, agencyId, actor, activityEntries);

    if (Array.isArray(taskData.team_ids)) {
      await syncTaskTeamIdsInTx(tx, {
        agencyId,
        taskId,
        clientId: updated.client_id,
        taskTitle: updated.title,
        desiredTeamIds: taskData.team_ids,
        actor,
      });
    }

    const [hydrated] = await hydrateTaskCollection(agencyId, [updated], tx);
    return hydrated;
  });
};

const assignIndividualTask = async (
  agencyId,
  taskId,
  assignedTo,
  actor = null,
  expectedUpdatedAt = null
) => {
  return updateTask(
    agencyId,
    taskId,
    { assigned_to: assignedTo },
    actor,
    expectedUpdatedAt
  );
};

const updateTaskStatus = async (
  agencyId,
  taskId,
  status,
  actor = null,
  expectedUpdatedAt = null
) => {
  let parsedExpectedAt = null;
  if (expectedUpdatedAt) {
    parsedExpectedAt = new Date(expectedUpdatedAt);
    if (Number.isNaN(parsedExpectedAt.getTime())) {
      throw createHttpError(400, 'Invalid X-Expected-Updated-At timestamp');
    }
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${taskId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existingTask = await findTaskOrThrow(agencyId, taskId, {
      tx,
      requireActiveClient: true,
    });

    if (
      actor?.role === ROLES.EMPLOYEE &&
      existingTask.assigned_to !== actor.userId
    ) {
      throw createHttpError(
        403,
        'You can only update status on tasks assigned to you'
      );
    }

    if (
      parsedExpectedAt &&
      existingTask.updated_at.toISOString() !== parsedExpectedAt.toISOString()
    ) {
      throw createHttpError(
        409,
        'Task was modified by another user. Refreshing board.'
      );
    }

    await assertPrerequisitesDone(agencyId, taskId, status, tx);

    const updated = await tx.tasks.update({
      where: { id_agency_id: { id: taskId, agency_id: agencyId } },
      data: {
        status,
        updated_at: new Date(),
      },
      include: {
        task_dependencies_task_dependencies_task_id_agency_idTotasks: {
          include: {
            tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
              select: {
                id: true,
                title: true,
                status: true,
                due_date: true,
              },
            },
          },
        },
      },
    });

    if (existingTask.status !== status) {
      const isDone = status === 'done';
      await recordActivity(tx, {
        agencyId,
        clientId: updated.client_id,
        actor,
        action: isDone ? 'TASK_COMPLETED' : 'TASK_STATUS_CHANGED',
        category: 'task',
        entityType: 'task',
        entityId: updated.id,
        description: isDone
          ? `Completed task "${updated.title}"`
          : `Changed status of "${updated.title}" from ${existingTask.status} to ${status}`,
        metadata: {
          taskTitle: updated.title,
          previousStatus: existingTask.status,
          newStatus: status,
          assigneeId: updated.assigned_to ? updated.assigned_to.toString() : null,
        },
      });
    }

    const [hydrated] = await hydrateTaskCollection(agencyId, [updated], tx);
    return hydrated;
  });
};

const getTaskDependencies = async (
  agencyId,
  taskId,
  actor = null,
  tx = prisma
) => {
  const task = await findTaskOrThrow(agencyId, taskId, { tx });

  if (actor?.role === ROLES.EMPLOYEE) {
    const allowed = await canActorViewTask(agencyId, task, actor, tx);
    if (!allowed) {
      throw createHttpError(
        403,
        'You can only view dependencies of tasks you have access to'
      );
    }
  }

  const rows = await tx.task_dependencies.findMany({
    where: {
      task_id: taskId,
      agency_id: agencyId,
    },
    include: {
      tasks_task_dependencies_depends_on_task_id_agency_idTotasks: {
        select: {
          id: true,
          title: true,
          status: true,
          due_date: true,
          client_id: true,
        },
      },
    },
    orderBy: { created_at: 'asc' },
  });

  return rows.map(
    (r) => r.tasks_task_dependencies_depends_on_task_id_agency_idTotasks
  );
};

const wouldCreateCycle = async (agencyId, taskId, dependsOnTaskId, tx = prisma) => {
  const allEdges = await tx.task_dependencies.findMany({
    where: { agency_id: agencyId },
    select: { task_id: true, depends_on_task_id: true },
  });

  const adj = new Map();
  for (const edge of allEdges) {
    const from = edge.task_id.toString();
    const to = edge.depends_on_task_id.toString();
    if (!adj.has(from)) adj.set(from, []);
    adj.get(from).push(to);
  }

  const target = taskId.toString();
  const queue = [dependsOnTaskId.toString()];
  const visited = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === target) {
      return true;
    }
    if (visited.has(current)) continue;
    visited.add(current);

    const neighbors = adj.get(current) || [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        queue.push(next);
      }
    }
  }

  return false;
};

const addTaskDependency = async (
  agencyId,
  taskId,
  dependsOnTaskId,
  actor = null
) => {
  if (taskId === dependsOnTaskId) {
    throw createHttpError(400, 'A task cannot depend on itself');
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM agencies WHERE id = ${agencyId} FOR UPDATE`;

    const [task, prerequisite] = await Promise.all([
      findTaskOrThrow(agencyId, taskId, { tx, requireActiveClient: true }),
      findTaskOrThrow(agencyId, dependsOnTaskId, {
        tx,
        requireActiveClient: true,
      }),
    ]);

    if (task.client_id !== prerequisite.client_id) {
      throw createHttpError(
        400,
        'Dependencies can only link tasks belonging to the same client'
      );
    }

    const existing = await tx.task_dependencies.findUnique({
      where: {
        task_id_depends_on_task_id: {
          task_id: taskId,
          depends_on_task_id: dependsOnTaskId,
        },
      },
    });

    if (existing) {
      throw createHttpError(400, 'This task dependency already exists');
    }

    const createsCycle = await wouldCreateCycle(
      agencyId,
      taskId,
      dependsOnTaskId,
      tx
    );
    if (createsCycle) {
      throw createHttpError(
        400,
        'Dependency rejected: it would create a circular dependency loop'
      );
    }

    await tx.task_dependencies.create({
      data: {
        task_id: taskId,
        depends_on_task_id: dependsOnTaskId,
        agency_id: agencyId,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId: task.client_id,
      actor,
      action: 'TASK_DEPENDENCY_ADDED',
      category: 'task',
      entityType: 'task',
      entityId: taskId,
      description: `Linked prerequisite "${prerequisite.title}" to "${task.title}"`,
      metadata: {
        taskTitle: task.title,
        prerequisiteTitle: prerequisite.title,
        assigneeId: task.assigned_to ? task.assigned_to.toString() : null,
      },
    });

    return getTaskDependencies(agencyId, taskId, null, tx);
  });
};

const removeTaskDependency = async (
  agencyId,
  taskId,
  dependsOnTaskId,
  actor = null
) => {
  return prisma.$transaction(async (tx) => {
    const task = await findTaskOrThrow(agencyId, taskId, {
      tx,
      requireActiveClient: true,
    });

    const deleted = await tx.task_dependencies.deleteMany({
      where: {
        task_id: taskId,
        depends_on_task_id: dependsOnTaskId,
        agency_id: agencyId,
      },
    });

    if (deleted.count === 0) {
      throw createHttpError(404, 'Dependency not found');
    }

    await recordActivity(tx, {
      agencyId,
      clientId: task.client_id,
      actor,
      action: 'TASK_DEPENDENCY_REMOVED',
      category: 'task',
      entityType: 'task',
      entityId: taskId,
      description: `Removed prerequisite from task "${task.title}"`,
      metadata: {
        taskTitle: task.title,
        dependsOnTaskId: dependsOnTaskId.toString(),
        assigneeId: task.assigned_to ? task.assigned_to.toString() : null,
      },
    });

    return getTaskDependencies(agencyId, taskId, null, tx);
  });
};

const getOverdueTasks = async (agencyId, actor = null, filters = {}) => {
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const where = {
    ...buildAccessibleTasksWhere(agencyId, actor),
    status: { not: 'done' },
    due_date: { lt: todayUtc },
  };

  if (!isEmployee) {
    if (filters.assigned_to === 'unassigned') {
      where.assigned_to = null;
    } else if (filters.assigned_to) {
      where.assigned_to = BigInt(filters.assigned_to);
    }
  } else if (filters.assigned_to === actor.userId?.toString()) {
    where.assigned_to = actor.userId;
  }

  if (filters.team_id) {
    where.task_team_assignments = {
      some: {
        agency_id: agencyId,
        team_id: BigInt(filters.team_id),
        status: 'ACTIVE',
      },
    };
  }

  const overdueTasks = await prisma.tasks.findMany({
    where,
    include: {
      clients: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
    },
    orderBy: [{ due_date: 'asc' }, { id: 'asc' }],
  });

  const [teamsMap, usersMap] = await Promise.all([
    hydrateTaskTeamsMap(
      agencyId,
      overdueTasks.map((t) => t.id)
    ),
    hydrateTaskUsersMap(
      agencyId,
      overdueTasks.map((t) => t.assigned_to).filter(Boolean)
    ),
  ]);

  return overdueTasks.map(({ clients, ...task }) => {
    const dueMs = task.due_date.getTime();
    const daysOverdue = Math.max(
      1,
      Math.floor((todayUtc.getTime() - dueMs) / (1000 * 60 * 60 * 24))
    );
    return {
      ...task,
      daysOverdue,
      client: clients,
      assignee: task.assigned_to
        ? usersMap.get(task.assigned_to.toString()) || null
        : null,
      teams: teamsMap.get(task.id.toString()) || [],
    };
  });
};

export {
  getTasksByClient,
  listTasks,
  getTaskById,
  createTask,
  updateTask,
  updateTaskStatus,
  assignIndividualTask,
  findTaskOrThrow,
  getTaskDependencies,
  addTaskDependency,
  removeTaskDependency,
  getOverdueTasks,
};
