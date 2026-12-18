import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import {
  ROLES,
  MEMBERSHIP_STATUSES,
  CLIENT_ACCESS_LEVELS,
  CLIENT_MEMBERSHIP_STATUSES,
  CLIENT_TEAM_STATUSES,
} from '../config/permissions.js';
import {
  buildAccessibleClientsWhere,
  resolveClientAccess,
} from './clientPolicy.service.js';
import {
  hydrateTaskTeamsMap,
  hydrateTaskUsersMap,
} from './taskAssignment.service.js';

const MAX_RECURSION_DEPTH = 100;

const getUtcDateIso = (date = new Date()) => date.toISOString().slice(0, 10);

const addUtcDaysIso = (isoDate, deltaDays) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const resolveDateWindow = ({
  start_date: startDateStr,
  end_date: endDateStr,
  due_soon_days: dueSoonDays = 7,
} = {}) => {
  const todayIso = getUtcDateIso(new Date());
  const dueSoonEndIso = addUtcDaysIso(todayIso, dueSoonDays);

  const startBoundary = startDateStr
    ? new Date(`${startDateStr}T00:00:00.000Z`)
    : null;
  const endBoundary = endDateStr
    ? new Date(`${endDateStr}T23:59:59.999Z`)
    : null;

  return {
    todayIso,
    dueSoonDays,
    dueSoonEndIso,
    startDateStr: startDateStr || null,
    endDateStr: endDateStr || null,
    startBoundary,
    endBoundary,
  };
};

const sqlBigIntArray = (ids) => {
  if (!ids || ids.length === 0) {
    return Prisma.sql`ARRAY[]::bigint[]`;
  }
  return Prisma.sql`ARRAY[${Prisma.join(ids.map((id) => BigInt(id)))}]::bigint[]`;
};

const fetchSubordinateUserIds = async (agencyId, managerUserId) => {
  const managerMembership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: managerUserId,
        agency_id: agencyId,
      },
    },
    select: { id: true },
  });

  if (!managerMembership) {
    return [];
  }

  const rows = await prisma.$queryRaw`
    WITH RECURSIVE tree AS (
      SELECT id, user_id, reports_to_membership_id, ARRAY[id] AS path, 0 AS depth
      FROM agency_memberships
      WHERE id = ${managerMembership.id}
        AND agency_id = ${agencyId}
      UNION ALL
      SELECT m.id, m.user_id, m.reports_to_membership_id, tree.path || m.id, tree.depth + 1
      FROM agency_memberships m
      INNER JOIN tree
        ON m.reports_to_membership_id = tree.id
       AND m.agency_id = ${agencyId}
      WHERE NOT (m.id = ANY(tree.path))
        AND tree.depth < ${MAX_RECURSION_DEPTH}
    )
    SELECT user_id
    FROM tree
    WHERE depth > 0
  `;

  return rows.map((r) => r.user_id);
};

const resolveAnalyticsScope = async (agencyId, actor) => {
  const role = actor?.role;

  if (role === ROLES.ADMIN) {
    return {
      role,
      scopeType: 'agency',
      permittedDepartmentIds: null,
      permittedTeamIds: null,
      permittedEmployeeIds: null,
      managerTeamIds: null,
    };
  }

  if (role === ROLES.VIEWER) {
    return {
      role,
      scopeType: 'viewer_readonly',
      permittedDepartmentIds: null,
      permittedTeamIds: null,
      permittedEmployeeIds: [],
      managerTeamIds: [],
    };
  }

  const [managedTeamRows, memberTeamRows] = await Promise.all([
    prisma.team_managers.findMany({
      where: {
        agency_id: agencyId,
        user_id: actor.userId,
        teams: { status: 'ACTIVE' },
      },
      select: {
        team_id: true,
        teams: {
          select: {
            department_id: true,
            departments: { select: { status: true } },
          },
        },
      },
    }),
    prisma.team_memberships.findMany({
      where: {
        agency_id: agencyId,
        user_id: actor.userId,
        status: MEMBERSHIP_STATUSES.ACTIVE,
        teams: { status: 'ACTIVE' },
      },
      select: {
        team_id: true,
        teams: {
          select: {
            department_id: true,
            departments: { select: { status: true } },
          },
        },
      },
    }),
  ]);

  const permittedTeamSet = new Set();
  const managedTeamSet = new Set();
  const permittedDeptSet = new Set();

  for (const row of managedTeamRows) {
    const tStr = row.team_id.toString();
    managedTeamSet.add(tStr);
    permittedTeamSet.add(tStr);
    if (row.teams?.department_id && row.teams?.departments?.status === 'ACTIVE') {
      permittedDeptSet.add(row.teams.department_id.toString());
    }
  }

  for (const row of memberTeamRows) {
    const tStr = row.team_id.toString();
    permittedTeamSet.add(tStr);
    if (row.teams?.department_id && row.teams?.departments?.status === 'ACTIVE') {
      permittedDeptSet.add(row.teams.department_id.toString());
    }
  }

  const permittedTeamIds = Array.from(permittedTeamSet).map((id) => BigInt(id));
  const managerTeamIds = Array.from(managedTeamSet).map((id) => BigInt(id));

  if (role === ROLES.EMPLOYEE) {
    return {
      role,
      scopeType: 'employee_self',
      permittedDepartmentIds: Array.from(permittedDeptSet).map((id) => BigInt(id)),
      permittedTeamIds,
      permittedEmployeeIds: [actor.userId],
      managerTeamIds,
    };
  }

  const [subordinateIds, managedMemberRows] = await Promise.all([
    fetchSubordinateUserIds(agencyId, actor.userId),
    managerTeamIds.length > 0
      ? prisma.team_memberships.findMany({
          where: {
            agency_id: agencyId,
            team_id: { in: managerTeamIds },
            status: MEMBERSHIP_STATUSES.ACTIVE,
          },
          select: { user_id: true },
        })
      : Promise.resolve([]),
  ]);

  const empIdSet = new Set([actor.userId.toString()]);
  for (const uid of subordinateIds) empIdSet.add(uid.toString());
  for (const row of managedMemberRows) empIdSet.add(row.user_id.toString());

  return {
    role,
    scopeType: 'manager_scoped',
    permittedDepartmentIds: Array.from(permittedDeptSet).map((id) => BigInt(id)),
    permittedTeamIds,
    permittedEmployeeIds: Array.from(empIdSet).map((id) => BigInt(id)),
    managerTeamIds,
  };
};

const buildClientVisibilitySql = (agencyId, actor) => {
  if (!actor || actor.role !== ROLES.EMPLOYEE) {
    return Prisma.sql`TRUE`;
  }
  const uid = actor.userId;
  return Prisma.sql`(
    c.owner_user_id = ${uid}
    OR EXISTS (
      SELECT 1 FROM client_memberships cm
      WHERE cm.agency_id = ${agencyId}
        AND cm.client_id = c.id
        AND cm.user_id = ${uid}
        AND cm.status = ${CLIENT_MEMBERSHIP_STATUSES.ACTIVE}
    )
    OR EXISTS (
      SELECT 1 FROM client_team_memberships ctm
      INNER JOIN teams ctm_t ON ctm_t.id = ctm.team_id AND ctm_t.agency_id = ctm.agency_id
      INNER JOIN team_memberships ctm_tm ON ctm_tm.team_id = ctm.team_id AND ctm_tm.agency_id = ctm.agency_id
      WHERE ctm.agency_id = ${agencyId}
        AND ctm.client_id = c.id
        AND ctm.status = ${CLIENT_TEAM_STATUSES.ACTIVE}
        AND ctm_t.status = 'ACTIVE'
        AND ctm_tm.user_id = ${uid}
        AND ctm_tm.status = ${MEMBERSHIP_STATUSES.ACTIVE}
    )
    OR EXISTS (
      SELECT 1 FROM tasks tx_c
      WHERE tx_c.agency_id = ${agencyId}
        AND tx_c.client_id = c.id
        AND tx_c.assigned_to = ${uid}
    )
  )`;
};

const buildTaskVisibilitySql = (agencyId, actor, scope) => {
  if (!actor || actor.role === ROLES.ADMIN || actor.role === ROLES.VIEWER) {
    return Prisma.sql`TRUE`;
  }

  if (actor.role === ROLES.EMPLOYEE) {
    const uid = actor.userId;
    return Prisma.sql`(
      ${buildClientVisibilitySql(agencyId, actor)}
      AND (
        t.assigned_to = ${uid}
        OR EXISTS (
          SELECT 1 FROM task_team_assignments tta_e
          INNER JOIN teams tm_e ON tm_e.id = tta_e.team_id AND tm_e.agency_id = tta_e.agency_id
          WHERE tta_e.agency_id = ${agencyId}
            AND tta_e.task_id = t.id
            AND tta_e.status = 'ACTIVE'
            AND tm_e.status = 'ACTIVE'
            AND (
              EXISTS (
                SELECT 1 FROM team_memberships mem_e
                WHERE mem_e.agency_id = ${agencyId}
                  AND mem_e.team_id = tta_e.team_id
                  AND mem_e.user_id = ${uid}
                  AND mem_e.status = ${MEMBERSHIP_STATUSES.ACTIVE}
              )
              OR EXISTS (
                SELECT 1 FROM team_managers mgr_e
                WHERE mgr_e.agency_id = ${agencyId}
                  AND mgr_e.team_id = tta_e.team_id
                  AND mgr_e.user_id = ${uid}
              )
            )
        )
      )
    )`;
  }

  const teamArrSql = sqlBigIntArray(scope.permittedTeamIds || []);
  const empArrSql = sqlBigIntArray(scope.permittedEmployeeIds || []);

  return Prisma.sql`(
    t.created_by = ${actor.userId}
    OR t.assigned_to = ANY(${empArrSql})
    OR EXISTS (
      SELECT 1 FROM task_team_assignments tta_m
      INNER JOIN teams tm_m ON tm_m.id = tta_m.team_id AND tm_m.agency_id = tta_m.agency_id
      WHERE tta_m.agency_id = ${agencyId}
        AND tta_m.task_id = t.id
        AND tta_m.status = 'ACTIVE'
        AND tm_m.status = 'ACTIVE'
        AND tta_m.team_id = ANY(${teamArrSql})
    )
  )`;
};

const validateAndBuildTaskFiltersSql = async (
  agencyId,
  actor,
  scope,
  filters,
  windowBounds,
  { applyCreatedDateRange = true } = {}
) => {
  const conditions = [
    Prisma.sql`t.agency_id = ${agencyId}`,
    Prisma.sql`c.archived_at IS NULL`,
    buildTaskVisibilitySql(agencyId, actor, scope),
  ];

  if (filters.client_id) {
    const cid = BigInt(filters.client_id);
    await resolveClientAccess(agencyId, cid, actor, {
      requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
    });
    conditions.push(Prisma.sql`t.client_id = ${cid}`);
  }

  if (filters.department_id) {
    const deptId = BigInt(filters.department_id);
    const dept = await prisma.departments.findFirst({
      where: { id: deptId, agency_id: agencyId },
      select: { id: true, status: true },
    });
    if (!dept) {
      throw createHttpError(404, 'Department not found in this agency');
    }
    if (
      scope.permittedDepartmentIds !== null &&
      !scope.permittedDepartmentIds.some((id) => id === deptId)
    ) {
      throw createHttpError(
        403,
        'You do not have analytics access to this department'
      );
    }
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1 FROM task_team_assignments tta_df
        INNER JOIN teams tm_df ON tm_df.id = tta_df.team_id AND tm_df.agency_id = tta_df.agency_id
        INNER JOIN departments d_df ON d_df.id = tm_df.department_id AND d_df.agency_id = tm_df.agency_id
        WHERE tta_df.agency_id = ${agencyId}
          AND tta_df.task_id = t.id
          AND tta_df.status = 'ACTIVE'
          AND tm_df.status = 'ACTIVE'
          AND d_df.status = 'ACTIVE'
          AND tm_df.department_id = ${deptId}
      )
    `);
  }

  if (filters.team_id) {
    const teamId = BigInt(filters.team_id);
    const team = await prisma.teams.findFirst({
      where: { id: teamId, agency_id: agencyId },
      select: { id: true, status: true },
    });
    if (!team) {
      throw createHttpError(404, 'Team not found in this agency');
    }
    if (
      scope.permittedTeamIds !== null &&
      !scope.permittedTeamIds.some((id) => id === teamId)
    ) {
      throw createHttpError(403, 'You do not have analytics access to this team');
    }
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1 FROM task_team_assignments tta_tf
        INNER JOIN teams tm_tf ON tm_tf.id = tta_tf.team_id AND tm_tf.agency_id = tta_tf.agency_id
        WHERE tta_tf.agency_id = ${agencyId}
          AND tta_tf.task_id = t.id
          AND tta_tf.status = 'ACTIVE'
          AND tm_tf.status = 'ACTIVE'
          AND tta_tf.team_id = ${teamId}
      )
    `);
  }

  if (filters.assigned_to) {
    if (filters.assigned_to === 'unassigned') {
      if (actor?.role === ROLES.EMPLOYEE) {
        throw createHttpError(
          403,
          'Employees cannot filter analytics by unassigned tasks'
        );
      }
      conditions.push(Prisma.sql`t.assigned_to IS NULL`);
    } else {
      const targetId = BigInt(filters.assigned_to);
      const membership = await prisma.agency_memberships.findUnique({
        where: {
          user_id_agency_id: {
            user_id: targetId,
            agency_id: agencyId,
          },
        },
        select: { user_id: true },
      });
      if (!membership) {
        throw createHttpError(404, 'Assigned user not found in this agency');
      }
      if (actor?.role === ROLES.EMPLOYEE && targetId !== actor.userId) {
        throw createHttpError(
          403,
          'You can only filter employee analytics to yourself'
        );
      }
      if (
        actor?.role === ROLES.MANAGER &&
        scope.permittedEmployeeIds !== null &&
        !scope.permittedEmployeeIds.some((id) => id === targetId)
      ) {
        throw createHttpError(
          403,
          'You do not have analytics access to this employee'
        );
      }
      conditions.push(Prisma.sql`t.assigned_to = ${targetId}`);
    }
  }

  if (filters.status) {
    conditions.push(Prisma.sql`t.status = ${filters.status}`);
  }

  if (filters.priority) {
    conditions.push(Prisma.sql`t.priority = ${filters.priority}`);
  }

  if (applyCreatedDateRange) {
    if (windowBounds.startBoundary) {
      conditions.push(Prisma.sql`t.created_at >= ${windowBounds.startBoundary}`);
    }
    if (windowBounds.endBoundary) {
      conditions.push(Prisma.sql`t.created_at <= ${windowBounds.endBoundary}`);
    }
  }

  return Prisma.join(conditions, ' AND ');
};

const queryTaskSummaryMetrics = async (agencyId, whereSql, windowBounds) => {
  const rows = await prisma.$queryRaw`
    WITH latest_completions AS (
      SELECT DISTINCT ON (al.entity_id)
        al.entity_id AS task_id,
        al.created_at AS completed_at
      FROM activity_logs al
      WHERE al.agency_id = ${agencyId}
        AND al.category = 'task'
        AND al.entity_type = 'task'
        AND al.action = 'TASK_COMPLETED'
        AND al.entity_id IS NOT NULL
      ORDER BY al.entity_id, al.created_at DESC, al.id DESC
    )
    SELECT
      COUNT(DISTINCT t.id)::int AS total_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'done')::int AS completed_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'in_progress')::int AS in_progress_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'todo')::int AS pending_tasks,
      COUNT(DISTINCT t.id) FILTER (
        WHERE t.status <> 'done'
          AND t.due_date IS NOT NULL
          AND t.due_date < ${windowBounds.todayIso}::date
      )::int AS overdue_tasks,
      COUNT(DISTINCT t.id) FILTER (
        WHERE t.status <> 'done'
          AND t.due_date IS NOT NULL
          AND t.due_date >= ${windowBounds.todayIso}::date
          AND t.due_date <= ${windowBounds.dueSoonEndIso}::date
      )::int AS due_soon_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.assigned_to IS NULL)::int AS without_assignee,
      COUNT(DISTINCT t.id) FILTER (WHERE t.due_date IS NULL)::int AS without_due_date,
      COUNT(DISTINCT t.id) FILTER (WHERE t.priority = 'low')::int AS priority_low,
      COUNT(DISTINCT t.id) FILTER (WHERE t.priority = 'medium')::int AS priority_medium,
      COUNT(DISTINCT t.id) FILTER (WHERE t.priority = 'high')::int AS priority_high,
      COUNT(DISTINCT t.id) FILTER (
        WHERE t.status = 'done'
          AND lc.completed_at IS NOT NULL
          AND lc.completed_at >= t.created_at
      )::int AS completed_sample_size,
      ROUND(
        AVG(
          CASE
            WHEN t.status = 'done'
              AND lc.completed_at IS NOT NULL
              AND lc.completed_at >= t.created_at
            THEN EXTRACT(EPOCH FROM (lc.completed_at - t.created_at)) / 3600.0
            ELSE NULL
          END
        )::numeric,
        2
      )::float8 AS avg_completion_hours
    FROM tasks t
    INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
    LEFT JOIN latest_completions lc ON lc.task_id = t.id
    WHERE ${whereSql}
  `;

  const row = rows[0] || {};
  const totalTasks = Number(row.total_tasks || 0);
  const completedTasks = Number(row.completed_tasks || 0);
  const inProgressTasks = Number(row.in_progress_tasks || 0);
  const pendingTasks = Number(row.pending_tasks || 0);
  const overdueTasks = Number(row.overdue_tasks || 0);
  const dueSoonTasks = Number(row.due_soon_tasks || 0);
  const withoutAssignee = Number(row.without_assignee || 0);
  const withoutDueDate = Number(row.without_due_date || 0);
  const openTasks = pendingTasks + inProgressTasks;
  const completedSampleSize = Number(row.completed_sample_size || 0);
  const untrackedCompletedCount = Math.max(0, completedTasks - completedSampleSize);

  return {
    summary: {
      totalTasks,
      completedTasks,
      inProgressTasks,
      pendingTasks,
      openTasks,
      overdueTasks,
      dueSoonTasks,
      withoutAssignee,
      withoutDueDate,
      completionRate:
        totalTasks === 0
          ? 0
          : Number(((completedTasks / totalTasks) * 100).toFixed(1)),
      overdueRate:
        totalTasks === 0
          ? 0
          : Number(((overdueTasks / totalTasks) * 100).toFixed(1)),
      openOverdueRate:
        openTasks === 0
          ? 0
          : Number(((overdueTasks / openTasks) * 100).toFixed(1)),
      avgCompletionHours:
        completedSampleSize > 0 && row.avg_completion_hours !== null
          ? Number(row.avg_completion_hours)
          : null,
      completedSampleSize,
      untrackedCompletedCount,
    },
    statusDistribution: [
      { status: 'todo', label: 'To Do', count: pendingTasks },
      { status: 'in_progress', label: 'In Progress', count: inProgressTasks },
      { status: 'done', label: 'Done', count: completedTasks },
    ],
    priorityDistribution: [
      { priority: 'high', label: 'High', count: Number(row.priority_high || 0) },
      { priority: 'medium', label: 'Medium', count: Number(row.priority_medium || 0) },
      { priority: 'low', label: 'Low', count: Number(row.priority_low || 0) },
    ],
  };
};

const queryPaginatedTaskRows = async (
  agencyId,
  whereSql,
  { page = 1, limit = 10, orderSql }
) => {
  const skip = (page - 1) * limit;
  const orderClause =
    orderSql ||
    Prisma.sql`t.due_date ASC NULLS LAST, t.created_at DESC, t.id DESC`;

  const [countRows, rawTasks] = await Promise.all([
    prisma.$queryRaw`
      SELECT COUNT(DISTINCT t.id)::int AS total
      FROM tasks t
      INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
      WHERE ${whereSql}
    `,
    prisma.$queryRaw`
      SELECT
        t.id,
        t.client_id,
        c.name AS client_name,
        t.assigned_to,
        t.created_by,
        t.title,
        t.status,
        t.priority,
        t.due_date,
        t.created_at,
        t.updated_at
      FROM tasks t
      INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
      WHERE ${whereSql}
      ORDER BY ${orderClause}
      OFFSET ${skip}
      LIMIT ${limit}
    `,
  ]);

  const total = Number(countRows[0]?.total || 0);
  const taskIds = rawTasks.map((t) => t.id);
  const userIds = rawTasks.flatMap((t) => [t.assigned_to, t.created_by]);

  const [teamsMap, usersMap] = await Promise.all([
    hydrateTaskTeamsMap(agencyId, taskIds),
    hydrateTaskUsersMap(agencyId, userIds),
  ]);

  const items = rawTasks.map((t) => ({
    id: t.id.toString(),
    title: t.title,
    status: t.status,
    priority: t.priority,
    due_date: t.due_date ? t.due_date.toISOString().slice(0, 10) : null,
    client: {
      id: t.client_id.toString(),
      name: t.client_name,
    },
    assignee: t.assigned_to
      ? usersMap.get(t.assigned_to.toString()) || null
      : null,
    creator: t.created_by
      ? usersMap.get(t.created_by.toString()) || null
      : null,
    teams: teamsMap.get(t.id.toString()) || [],
    created_at: t.created_at ? t.created_at.toISOString() : null,
    updated_at: t.updated_at ? t.updated_at.toISOString() : null,
  }));

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    items,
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

const getMetricDefinitions = (windowBounds) => ({
  timezone: 'UTC',
  referenceDateUtc: windowBounds.todayIso,
  dueSoonWindowDays: windowBounds.dueSoonDays,
  dueSoonWindowEndUtc: windowBounds.dueSoonEndIso,
  completedStatus: 'done',
  inProgressStatus: 'in_progress',
  pendingStatus: 'todo',
  overdueRule: 'status != done AND due_date < referenceDateUtc',
  dueSoonRule: 'status != done AND due_date >= referenceDateUtc AND due_date <= dueSoonWindowEndUtc',
  archivedClientsExcluded: true,
  inactiveMembershipsExcluded: true,
  inactiveTeamsExcludedFromActiveCounts: true,
  deduplicationRule: 'Tasks are deduplicated by distinct task.id across multiple team and department assignments.',
  completionTimestampSource:
    'Verified TASK_COMPLETED events in activity_logs for tasks currently in done status; legacy/seeded done tasks without an event are reported as untracked rather than estimated.',
});

const getAgencyOverviewAnalytics = async (agencyId, actor, query = {}) => {
  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);
  const summaryWhereSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    query,
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const overdueWhereSql = Prisma.sql`${summaryWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date`;
  const dueSoonWhereSql = Prisma.sql`${summaryWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date AND t.due_date <= ${windowBounds.dueSoonEndIso}::date`;

  const [
    activeClients,
    archivedClients,
    activeEmployees,
    suspendedEmployees,
    activeDepartments,
    activeTeams,
    inactiveTeams,
    metrics,
    overdueList,
    dueSoonList,
  ] = await Promise.all([
    prisma.clients.count({
      where: { agency_id: agencyId, archived_at: null },
    }),
    prisma.clients.count({
      where: { agency_id: agencyId, archived_at: { not: null } },
    }),
    prisma.agency_memberships.count({
      where: { agency_id: agencyId, status: MEMBERSHIP_STATUSES.ACTIVE },
    }),
    prisma.agency_memberships.count({
      where: { agency_id: agencyId, status: MEMBERSHIP_STATUSES.SUSPENDED },
    }),
    prisma.departments.count({
      where: { agency_id: agencyId, status: 'ACTIVE' },
    }),
    prisma.teams.count({
      where: {
        agency_id: agencyId,
        status: 'ACTIVE',
        departments: { status: 'ACTIVE' },
      },
    }),
    prisma.teams.count({
      where: { agency_id: agencyId, status: { not: 'ACTIVE' } },
    }),
    queryTaskSummaryMetrics(agencyId, summaryWhereSql, windowBounds),
    queryPaginatedTaskRows(agencyId, overdueWhereSql, {
      page: query.page || 1,
      limit: Math.min(query.limit || 10, 50),
      orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
    }),
    queryPaginatedTaskRows(agencyId, dueSoonWhereSql, {
      page: 1,
      limit: Math.min(query.limit || 10, 50),
      orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
    }),
  ]);

  return {
    scope: scope.scopeType,
    organizationCounts: {
      activeClients,
      archivedClients,
      activeEmployees,
      suspendedEmployees,
      activeDepartments,
      activeTeams,
      inactiveTeams,
    },
    summary: metrics.summary,
    statusDistribution: metrics.statusDistribution,
    priorityDistribution: metrics.priorityDistribution,
    overdueTasks: overdueList,
    upcomingDeadlines: dueSoonList,
    filtersApplied: {
      start_date: windowBounds.startDateStr,
      end_date: windowBounds.endDateStr,
      due_soon_days: windowBounds.dueSoonDays,
    },
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getTaskPerformanceAnalytics = async (agencyId, actor, query = {}) => {
  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);

  const summaryWhereSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    query,
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const overdueWhereSql = Prisma.sql`${summaryWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date`;
  const dueSoonWhereSql = Prisma.sql`${summaryWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date AND t.due_date <= ${windowBounds.dueSoonEndIso}::date`;

  const [metrics, tasks, overdueTasks, upcomingDeadlines] =
    await Promise.all([
      queryTaskSummaryMetrics(agencyId, summaryWhereSql, windowBounds),
      queryPaginatedTaskRows(agencyId, summaryWhereSql, {
        page: query.page || 1,
        limit: query.limit || 20,
      }),
      queryPaginatedTaskRows(agencyId, overdueWhereSql, {
        page: 1,
        limit: 10,
        orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
      }),
      queryPaginatedTaskRows(agencyId, dueSoonWhereSql, {
        page: 1,
        limit: 10,
        orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
      }),
    ]);

  return {
    scope: scope.scopeType,
    summary: metrics.summary,
    statusDistribution: metrics.statusDistribution,
    priorityDistribution: metrics.priorityDistribution,
    tasks,
    overdueTasks,
    upcomingDeadlines,
    filtersApplied: {
      start_date: windowBounds.startDateStr,
      end_date: windowBounds.endDateStr,
      due_soon_days: windowBounds.dueSoonDays,
      department_id: query.department_id || null,
      team_id: query.team_id || null,
      client_id: query.client_id || null,
      assigned_to: query.assigned_to || null,
      status: query.status || null,
      priority: query.priority || null,
    },
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getDepartmentAnalytics = async (agencyId, actor, query = {}) => {
  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);

  if (query.department_id) {
    const detail = await getDepartmentAnalyticsById(
      agencyId,
      BigInt(query.department_id),
      actor,
      query
    );
    return {
      scope: scope.scopeType,
      departments: [detail.department],
      multiDepartmentOverlapCount: 0,
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const deptWhere = {
    agency_id: agencyId,
    ...(query.include_inactive ? {} : { status: 'ACTIVE' }),
    ...(scope.permittedDepartmentIds !== null
      ? { id: { in: scope.permittedDepartmentIds } }
      : {}),
  };

  const departments = await prisma.departments.findMany({
    where: deptWhere,
    include: {
      teams: {
        where: query.include_inactive ? {} : { status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          status: true,
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  if (departments.length === 0) {
    return {
      scope: scope.scopeType,
      departments: [],
      multiDepartmentOverlapCount: 0,
      countingRules: {
        teamAssignedTasks:
          'Distinct tasks directly linked via ACTIVE task_team_assignments to active teams in the department.',
        memberAssignedTasks:
          'Distinct tasks individually assigned to an active member of an active team in the department.',
        totalUniqueTasks:
          'Distinct union of team-assigned tasks and member-assigned tasks inside the department (zero intra-department double counting).',
      },
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const taskVisSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      start_date: query.start_date,
      end_date: query.end_date,
      due_soon_days: query.due_soon_days,
      client_id: query.client_id,
      status: query.status,
      priority: query.priority,
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const deptIdsSql = sqlBigIntArray(departments.map((d) => d.id));

  const [deptRows, multiDeptRows, teamRows] = await Promise.all([
    prisma.$queryRaw`
      WITH visible_tasks AS (
        SELECT t.id, t.status, t.due_date, t.assigned_to
        FROM tasks t
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE ${taskVisSql}
      ),
      dept_team_tasks AS (
        SELECT DISTINCT tm.department_id, vt.id AS task_id, 'team' AS link_type
        FROM task_team_assignments tta
        INNER JOIN teams tm ON tm.id = tta.team_id AND tm.agency_id = tta.agency_id
        INNER JOIN visible_tasks vt ON vt.id = tta.task_id
        WHERE tta.agency_id = ${agencyId}
          AND tta.status = 'ACTIVE'
          AND tm.status = 'ACTIVE'
          AND tm.department_id = ANY(${deptIdsSql})
      ),
      dept_member_tasks AS (
        SELECT DISTINCT tm.department_id, vt.id AS task_id, 'member' AS link_type
        FROM team_memberships mem
        INNER JOIN teams tm ON tm.id = mem.team_id AND tm.agency_id = mem.agency_id
        INNER JOIN visible_tasks vt ON vt.assigned_to = mem.user_id
        WHERE mem.agency_id = ${agencyId}
          AND mem.status = ${MEMBERSHIP_STATUSES.ACTIVE}
          AND tm.status = 'ACTIVE'
          AND tm.department_id = ANY(${deptIdsSql})
      ),
      combined AS (
        SELECT department_id, task_id,
          BOOL_OR(link_type = 'team') AS is_team_assigned,
          BOOL_OR(link_type = 'member') AS is_member_assigned
        FROM (
          SELECT * FROM dept_team_tasks
          UNION ALL
          SELECT * FROM dept_member_tasks
        ) raw_links
        GROUP BY department_id, task_id
      )
      SELECT
        cb.department_id::text AS department_id,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned)::int AS team_assigned_total,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned AND vt.status = 'done')::int AS team_assigned_completed,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned AND vt.status = 'in_progress')::int AS team_assigned_in_progress,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned AND vt.status = 'todo')::int AS team_assigned_pending,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned AND vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date < ${windowBounds.todayIso}::date)::int AS team_assigned_overdue,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_team_assigned AND vt.assigned_to IS NULL)::int AS unassigned_team_workload,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE cb.is_member_assigned)::int AS member_assigned_total,
        COUNT(DISTINCT cb.task_id)::int AS total_unique_tasks,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE vt.status = 'done')::int AS completed_tasks,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE vt.status = 'in_progress')::int AS in_progress_tasks,
        COUNT(DISTINCT cb.task_id) FILTER (WHERE vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date < ${windowBounds.todayIso}::date)::int AS overdue_tasks
      FROM combined cb
      INNER JOIN visible_tasks vt ON vt.id = cb.task_id
      GROUP BY cb.department_id
    `,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS overlap_count
      FROM (
        SELECT tta.task_id
        FROM task_team_assignments tta
        INNER JOIN teams tm ON tm.id = tta.team_id AND tm.agency_id = tta.agency_id
        INNER JOIN departments d ON d.id = tm.department_id AND d.agency_id = tm.agency_id
        INNER JOIN tasks t ON t.id = tta.task_id AND t.agency_id = tta.agency_id
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE tta.agency_id = ${agencyId}
          AND tta.status = 'ACTIVE'
          AND tm.status = 'ACTIVE'
          AND d.status = 'ACTIVE'
          AND ${taskVisSql}
        GROUP BY tta.task_id
        HAVING COUNT(DISTINCT tm.department_id) > 1
      ) multi_depts
    `,
    prisma.$queryRaw`
      SELECT
        tm.id::text AS team_id,
        tm.department_id::text AS department_id,
        COUNT(DISTINCT vt.id)::int AS total_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'done')::int AS completed_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'in_progress')::int AS in_progress_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date < ${windowBounds.todayIso}::date)::int AS overdue_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.assigned_to IS NULL)::int AS unassigned_individual_tasks
      FROM teams tm
      LEFT JOIN task_team_assignments tta
        ON tta.team_id = tm.id
       AND tta.agency_id = tm.agency_id
       AND tta.status = 'ACTIVE'
      LEFT JOIN (
        SELECT t.id, t.status, t.due_date, t.assigned_to
        FROM tasks t
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE ${taskVisSql}
      ) vt ON vt.id = tta.task_id
      WHERE tm.agency_id = ${agencyId}
        AND tm.department_id = ANY(${deptIdsSql})
        AND tm.status = 'ACTIVE'
      GROUP BY tm.id, tm.department_id
    `,
  ]);

  const deptStatMap = new Map(deptRows.map((r) => [r.department_id, r]));
  const teamsByDeptMap = new Map();
  const teamStatsMap = new Map(teamRows.map((r) => [r.team_id, r]));

  for (const dept of departments) {
    const teamSummaries = dept.teams
      .filter((t) =>
        scope.permittedTeamIds !== null
          ? scope.permittedTeamIds.some((pid) => pid === t.id)
          : true
      )
      .map((t) => {
        const ts = teamStatsMap.get(t.id.toString()) || {};
        return {
          team_id: t.id.toString(),
          name: t.name,
          status: t.status,
          totalTasks: Number(ts.total_tasks || 0),
          completedTasks: Number(ts.completed_tasks || 0),
          inProgressTasks: Number(ts.in_progress_tasks || 0),
          overdueTasks: Number(ts.overdue_tasks || 0),
          unassignedIndividualTasks: Number(ts.unassigned_individual_tasks || 0),
        };
      });
    teamsByDeptMap.set(dept.id.toString(), teamSummaries);
  }

  const departmentItems = departments.map((dept) => {
    const ds = deptStatMap.get(dept.id.toString()) || {};
    const totalUnique = Number(ds.total_unique_tasks || 0);
    const completedTasks = Number(ds.completed_tasks || 0);
    return {
      department_id: dept.id.toString(),
      name: dept.name,
      description: dept.description || null,
      status: dept.status,
      activeTeamCount: dept.teams.filter((t) => t.status === 'ACTIVE').length,
      teamAssigned: {
        total: Number(ds.team_assigned_total || 0),
        completed: Number(ds.team_assigned_completed || 0),
        inProgress: Number(ds.team_assigned_in_progress || 0),
        pending: Number(ds.team_assigned_pending || 0),
        overdue: Number(ds.team_assigned_overdue || 0),
        unassignedWorkload: Number(ds.unassigned_team_workload || 0),
      },
      memberAssignedTotal: Number(ds.member_assigned_total || 0),
      totalUniqueTasks: totalUnique,
      completedTasks,
      inProgressTasks: Number(ds.in_progress_tasks || 0),
      overdueTasks: Number(ds.overdue_tasks || 0),
      completionRate:
        totalUnique === 0
          ? 0
          : Number(((completedTasks / totalUnique) * 100).toFixed(1)),
      teams: teamsByDeptMap.get(dept.id.toString()) || [],
    };
  });

  return {
    scope: scope.scopeType,
    departments: departmentItems,
    multiDepartmentOverlapCount: Number(multiDeptRows[0]?.overlap_count || 0),
    countingRules: {
      teamAssignedTasks:
        'Distinct tasks directly linked via ACTIVE task_team_assignments to active teams in the department.',
      memberAssignedTasks:
        'Distinct tasks individually assigned to an active member of an active team in the department.',
      totalUniqueTasks:
        'Distinct union of team-assigned tasks and member-assigned tasks inside the department (zero intra-department double counting).',
    },
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getDepartmentAnalyticsById = async (
  agencyId,
  departmentId,
  actor,
  query = {}
) => {
  const dept = await prisma.departments.findFirst({
    where: { id: departmentId, agency_id: agencyId },
    select: { id: true, name: true, status: true },
  });

  if (!dept) {
    throw createHttpError(404, 'Department not found');
  }

  const scope = await resolveAnalyticsScope(agencyId, actor);
  if (
    scope.permittedDepartmentIds !== null &&
    !scope.permittedDepartmentIds.some((id) => id === departmentId)
  ) {
    throw createHttpError(
      403,
      'You do not have analytics access to this department'
    );
  }

  const listResult = await getDepartmentAnalytics(agencyId, actor, {
    ...query,
    department_id: undefined,
    include_inactive: dept.status !== 'ACTIVE' ? true : query.include_inactive,
  });

  const departmentSummary = listResult.departments.find(
    (d) => d.department_id === departmentId.toString()
  );

  return {
    scope: scope.scopeType,
    department: departmentSummary || {
      department_id: dept.id.toString(),
      name: dept.name,
      status: dept.status,
      activeTeamCount: 0,
      teamAssigned: {
        total: 0,
        completed: 0,
        inProgress: 0,
        pending: 0,
        overdue: 0,
        unassignedWorkload: 0,
      },
      memberAssignedTotal: 0,
      totalUniqueTasks: 0,
      completedTasks: 0,
      inProgressTasks: 0,
      overdueTasks: 0,
      completionRate: 0,
      teams: [],
    },
    definitions: listResult.definitions,
  };
};

const getTeamAnalytics = async (agencyId, actor, query = {}) => {
  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);

  if (query.team_id) {
    const detail = await getTeamAnalyticsById(
      agencyId,
      BigInt(query.team_id),
      actor,
      query
    );
    return {
      scope: scope.scopeType,
      teams: [detail.team],
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const teamWhere = {
    agency_id: agencyId,
    ...(query.include_inactive
      ? {}
      : { status: 'ACTIVE', departments: { status: 'ACTIVE' } }),
    ...(query.department_id ? { department_id: BigInt(query.department_id) } : {}),
    ...(scope.permittedTeamIds !== null ? { id: { in: scope.permittedTeamIds } } : {}),
  };

  if (query.department_id) {
    const deptId = BigInt(query.department_id);
    const deptExists = await prisma.departments.findFirst({
      where: { id: deptId, agency_id: agencyId },
      select: { id: true },
    });
    if (!deptExists) {
      throw createHttpError(404, 'Department not found in this agency');
    }
    if (
      scope.permittedDepartmentIds !== null &&
      !scope.permittedDepartmentIds.some((id) => id === deptId)
    ) {
      throw createHttpError(
        403,
        'You do not have analytics access to this department'
      );
    }
  }

  const teams = await prisma.teams.findMany({
    where: teamWhere,
    include: {
      departments: { select: { id: true, name: true, status: true } },
      team_managers: {
        include: {
          users: {
            select: {
              id: true,
              name: true,
              agency_memberships: { select: { role: true, job_title: true, status: true } },
            },
          },
        },
        orderBy: [{ assigned_at: 'asc' }],
      },
      team_memberships: {
        where: { status: MEMBERSHIP_STATUSES.ACTIVE },
        include: {
          users: {
            select: {
              id: true,
              name: true,
              agency_memberships: { select: { role: true, job_title: true, status: true } },
            },
          },
        },
        orderBy: [{ joined_at: 'asc' }],
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });

  if (teams.length === 0) {
    return {
      scope: scope.scopeType,
      teams: [],
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const taskVisSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      start_date: query.start_date,
      end_date: query.end_date,
      due_soon_days: query.due_soon_days,
      client_id: query.client_id,
      status: query.status,
      priority: query.priority,
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const teamIdsSql = sqlBigIntArray(teams.map((t) => t.id));

  const [teamAggRows, memberBreakdownRows] = await Promise.all([
    prisma.$queryRaw`
      SELECT
        tta.team_id::text AS team_id,
        COUNT(DISTINCT vt.id)::int AS total_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'done')::int AS completed_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'in_progress')::int AS in_progress_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'todo')::int AS pending_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date < ${windowBounds.todayIso}::date)::int AS overdue_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date >= ${windowBounds.todayIso}::date AND vt.due_date <= ${windowBounds.dueSoonEndIso}::date)::int AS due_soon_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.assigned_to IS NULL)::int AS unassigned_individual_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.assigned_to IS NOT NULL)::int AS assigned_individual_tasks
      FROM task_team_assignments tta
      INNER JOIN teams tm ON tm.id = tta.team_id AND tm.agency_id = tta.agency_id
      INNER JOIN (
        SELECT t.id, t.status, t.due_date, t.assigned_to
        FROM tasks t
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE ${taskVisSql}
      ) vt ON vt.id = tta.task_id
      WHERE tta.agency_id = ${agencyId}
        AND tta.team_id = ANY(${teamIdsSql})
        AND tta.status = 'ACTIVE'
        AND tm.status = 'ACTIVE'
      GROUP BY tta.team_id
    `,
    prisma.$queryRaw`
      SELECT
        tta.team_id::text AS team_id,
        vt.assigned_to::text AS user_id,
        COUNT(DISTINCT vt.id)::int AS total_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'done')::int AS completed_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status = 'in_progress')::int AS in_progress_tasks,
        COUNT(DISTINCT vt.id) FILTER (WHERE vt.status <> 'done' AND vt.due_date IS NOT NULL AND vt.due_date < ${windowBounds.todayIso}::date)::int AS overdue_tasks
      FROM task_team_assignments tta
      INNER JOIN teams tm ON tm.id = tta.team_id AND tm.agency_id = tta.agency_id
      INNER JOIN (
        SELECT t.id, t.status, t.due_date, t.assigned_to
        FROM tasks t
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE ${taskVisSql}
          AND t.assigned_to IS NOT NULL
      ) vt ON vt.id = tta.task_id
      WHERE tta.agency_id = ${agencyId}
        AND tta.team_id = ANY(${teamIdsSql})
        AND tta.status = 'ACTIVE'
        AND tm.status = 'ACTIVE'
      GROUP BY tta.team_id, vt.assigned_to
    `,
  ]);

  const teamStatMap = new Map(teamAggRows.map((r) => [r.team_id, r]));
  const memberStatMap = new Map();
  for (const r of memberBreakdownRows) {
    memberStatMap.set(`${r.team_id}:${r.user_id}`, r);
  }

  const teamItems = teams.map((team) => {
    const tid = team.id.toString();
    const agg = teamStatMap.get(tid) || {};
    const totalTasks = Number(agg.total_tasks || 0);
    const completedTasks = Number(agg.completed_tasks || 0);

    const managers = team.team_managers
      .filter(
        (m) =>
          m.users?.agency_memberships?.status === MEMBERSHIP_STATUSES.ACTIVE
      )
      .map((m) => ({
        user_id: m.users.id.toString(),
        name: m.users.name,
        role: m.users.agency_memberships?.role || null,
        job_title: m.users.agency_memberships?.job_title || null,
      }));

    const members = team.team_memberships
      .filter(
        (m) =>
          m.users?.agency_memberships?.status === MEMBERSHIP_STATUSES.ACTIVE
      )
      .map((m) => {
        const uid = m.users.id.toString();
        const ms = memberStatMap.get(`${tid}:${uid}`) || {};
        return {
          user_id: uid,
          name: m.users.name,
          role: m.users.agency_memberships?.role || null,
          job_title: m.users.agency_memberships?.job_title || null,
          assignedTeamTasks: Number(ms.total_tasks || 0),
          completedTeamTasks: Number(ms.completed_tasks || 0),
          inProgressTeamTasks: Number(ms.in_progress_tasks || 0),
          overdueTeamTasks: Number(ms.overdue_tasks || 0),
        };
      });

    return {
      team_id: tid,
      name: team.name,
      status: team.status,
      department: team.departments
        ? {
            id: team.departments.id.toString(),
            name: team.departments.name,
            status: team.departments.status,
          }
        : null,
      managers,
      members,
      activeMemberCount: members.length,
      summary: {
        totalAssignedTasks: totalTasks,
        completedTasks,
        inProgressTasks: Number(agg.in_progress_tasks || 0),
        pendingTasks: Number(agg.pending_tasks || 0),
        overdueTasks: Number(agg.overdue_tasks || 0),
        dueSoonTasks: Number(agg.due_soon_tasks || 0),
        unassignedIndividualCount: Number(agg.unassigned_individual_tasks || 0),
        assignedIndividualCount: Number(agg.assigned_individual_tasks || 0),
        completionRate:
          totalTasks === 0
            ? 0
            : Number(((completedTasks / totalTasks) * 100).toFixed(1)),
      },
    };
  });

  return {
    scope: scope.scopeType,
    teams: teamItems,
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getTeamAnalyticsById = async (agencyId, teamId, actor, query = {}) => {
  const team = await prisma.teams.findFirst({
    where: { id: teamId, agency_id: agencyId },
    select: { id: true, name: true, status: true },
  });

  if (!team) {
    throw createHttpError(404, 'Team not found');
  }

  const scope = await resolveAnalyticsScope(agencyId, actor);
  if (
    scope.permittedTeamIds !== null &&
    !scope.permittedTeamIds.some((id) => id === teamId)
  ) {
    throw createHttpError(403, 'You do not have analytics access to this team');
  }

  const listResult = await getTeamAnalytics(agencyId, actor, {
    ...query,
    team_id: undefined,
    include_inactive: team.status !== 'ACTIVE' ? true : query.include_inactive,
  });

  const teamSummary = listResult.teams.find(
    (t) => t.team_id === teamId.toString()
  );

  return {
    scope: scope.scopeType,
    team: teamSummary,
    definitions: listResult.definitions,
  };
};

const getEmployeeAnalytics = async (agencyId, actor, query = {}) => {
  if (actor?.role === ROLES.VIEWER) {
    throw createHttpError(
      403,
      'Viewers cannot access individual employee analytics'
    );
  }

  if (query.user_id) {
    const detail = await getEmployeeAnalyticsById(
      agencyId,
      BigInt(query.user_id),
      actor,
      query
    );
    return {
      scope: detail.scope,
      employees: [detail.employee],
      notice: detail.notice,
      definitions: detail.definitions,
    };
  }

  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);

  const memberWhere = {
    agency_id: agencyId,
    status: MEMBERSHIP_STATUSES.ACTIVE,
    ...(scope.permittedEmployeeIds !== null
      ? { user_id: { in: scope.permittedEmployeeIds } }
      : {}),
  };

  const memberships = await prisma.agency_memberships.findMany({
    where: memberWhere,
    select: {
      user_id: true,
      role: true,
      job_title: true,
      status: true,
      users: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: [{ users: { name: 'asc' } }, { user_id: 'asc' }],
  });

  if (memberships.length === 0) {
    return {
      scope: scope.scopeType,
      employees: [],
      notice:
        'Workload and activity indicators only — created and assigned task counts do not represent an employee performance rating.',
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const userIdsSql = sqlBigIntArray(memberships.map((m) => m.user_id));

  const visibleTaskSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      start_date: query.start_date,
      end_date: query.end_date,
      due_soon_days: query.due_soon_days,
      client_id: query.client_id,
      department_id: query.department_id,
      team_id: query.team_id,
      status: query.status,
      priority: query.priority,
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const [assignedRows, createdRows] = await Promise.all([
    prisma.$queryRaw`
      WITH latest_completions AS (
        SELECT DISTINCT ON (al.entity_id)
          al.entity_id AS task_id,
          al.created_at AS completed_at
        FROM activity_logs al
        WHERE al.agency_id = ${agencyId}
          AND al.category = 'task'
          AND al.entity_type = 'task'
          AND al.action = 'TASK_COMPLETED'
          AND al.entity_id IS NOT NULL
        ORDER BY al.entity_id, al.created_at DESC, al.id DESC
      )
      SELECT
        t.assigned_to::text AS user_id,
        COUNT(DISTINCT t.id)::int AS total_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'done')::int AS completed_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'in_progress')::int AS in_progress_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'todo')::int AS pending_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date)::int AS overdue_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date AND t.due_date <= ${windowBounds.dueSoonEndIso}::date)::int AS due_soon_assigned,
        COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'done' AND lc.completed_at IS NOT NULL AND lc.completed_at >= t.created_at)::int AS completed_sample_size,
        ROUND(
          AVG(
            CASE
              WHEN t.status = 'done'
                AND lc.completed_at IS NOT NULL
                AND lc.completed_at >= t.created_at
              THEN EXTRACT(EPOCH FROM (lc.completed_at - t.created_at)) / 3600.0
              ELSE NULL
            END
          )::numeric,
          2
        )::float8 AS avg_completion_hours
      FROM tasks t
      INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
      LEFT JOIN latest_completions lc ON lc.task_id = t.id
      WHERE ${visibleTaskSql}
        AND t.assigned_to = ANY(${userIdsSql})
      GROUP BY t.assigned_to
    `,
    prisma.$queryRaw`
      SELECT
        t.created_by::text AS user_id,
        COUNT(DISTINCT t.id)::int AS total_created
      FROM tasks t
      INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
      WHERE ${visibleTaskSql}
        AND t.created_by = ANY(${userIdsSql})
      GROUP BY t.created_by
    `,
  ]);

  const assignedMap = new Map(assignedRows.map((r) => [r.user_id, r]));
  const createdMap = new Map(createdRows.map((r) => [r.user_id, r]));

  const employees = memberships.map((m) => {
    const uid = m.user_id.toString();
    const asg = assignedMap.get(uid) || {};
    const cr = createdMap.get(uid) || {};
    const totalAssigned = Number(asg.total_assigned || 0);
    const completedAssigned = Number(asg.completed_assigned || 0);
    const sampleSize = Number(asg.completed_sample_size || 0);

    return {
      user_id: uid,
      name: m.users.name,
      role: m.role,
      job_title: m.job_title || null,
      status: m.status,
      assignedWorkload: {
        total: totalAssigned,
        completed: completedAssigned,
        inProgress: Number(asg.in_progress_assigned || 0),
        pending: Number(asg.pending_assigned || 0),
        overdue: Number(asg.overdue_assigned || 0),
        dueSoon: Number(asg.due_soon_assigned || 0),
        completionRate:
          totalAssigned === 0
            ? 0
            : Number(((completedAssigned / totalAssigned) * 100).toFixed(1)),
        avgCompletionHours:
          sampleSize > 0 && asg.avg_completion_hours !== null
            ? Number(asg.avg_completion_hours)
            : null,
        completedSampleSize: sampleSize,
      },
      createdActivity: {
        totalCreated: Number(cr.total_created || 0),
      },
    };
  });

  return {
    scope: scope.scopeType,
    employees,
    notice:
      'Workload and activity indicators only — created and assigned task counts do not represent an employee performance rating.',
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getEmployeeAnalyticsById = async (
  agencyId,
  targetUserId,
  actor,
  query = {}
) => {
  if (actor?.role === ROLES.VIEWER) {
    throw createHttpError(
      403,
      'Viewers cannot access individual employee analytics'
    );
  }

  if (actor?.role === ROLES.EMPLOYEE && targetUserId !== actor.userId) {
    throw createHttpError(
      403,
      'You can only view your own employee analytics'
    );
  }

  const membership = await prisma.agency_memberships.findUnique({
    where: {
      user_id_agency_id: {
        user_id: targetUserId,
        agency_id: agencyId,
      },
    },
    select: {
      user_id: true,
      role: true,
      job_title: true,
      status: true,
      users: { select: { id: true, name: true } },
    },
  });

  if (!membership) {
    throw createHttpError(404, 'Employee not found in this agency');
  }

  const scope = await resolveAnalyticsScope(agencyId, actor);
  if (
    scope.permittedEmployeeIds !== null &&
    !scope.permittedEmployeeIds.some((id) => id === targetUserId)
  ) {
    throw createHttpError(
      403,
      'You do not have analytics access to this employee'
    );
  }

  const windowBounds = resolveDateWindow(query);
  const baseWhereSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      start_date: query.start_date,
      end_date: query.end_date,
      due_soon_days: query.due_soon_days,
      client_id: query.client_id,
      department_id: query.department_id,
      team_id: query.team_id,
      status: query.status,
      priority: query.priority,
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const assignedWhereSql = Prisma.sql`${baseWhereSql} AND t.assigned_to = ${targetUserId}`;
  const upcomingWhereSql = Prisma.sql`${assignedWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date`;
  const overdueWhereSql = Prisma.sql`${assignedWhereSql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date`;

  const [metrics, createdRows, upcomingDeadlines, overdueTasks] =
    await Promise.all([
      queryTaskSummaryMetrics(agencyId, assignedWhereSql, windowBounds),
      prisma.$queryRaw`
        SELECT COUNT(DISTINCT t.id)::int AS total_created
        FROM tasks t
        INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
        WHERE ${baseWhereSql}
          AND t.created_by = ${targetUserId}
      `,
      queryPaginatedTaskRows(agencyId, upcomingWhereSql, {
        page: query.page || 1,
        limit: Math.min(query.limit || 10, 50),
        orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
      }),
      queryPaginatedTaskRows(agencyId, overdueWhereSql, {
        page: 1,
        limit: Math.min(query.limit || 10, 50),
        orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
      }),
    ]);

  return {
    scope: scope.scopeType,
    employee: {
      user_id: membership.user_id.toString(),
      name: membership.users.name,
      role: membership.role,
      job_title: membership.job_title || null,
      status: membership.status,
      assignedWorkload: {
        total: metrics.summary.totalTasks,
        completed: metrics.summary.completedTasks,
        inProgress: metrics.summary.inProgressTasks,
        pending: metrics.summary.pendingTasks,
        overdue: metrics.summary.overdueTasks,
        dueSoon: metrics.summary.dueSoonTasks,
        completionRate: metrics.summary.completionRate,
        avgCompletionHours: metrics.summary.avgCompletionHours,
        completedSampleSize: metrics.summary.completedSampleSize,
      },
      createdActivity: {
        totalCreated: Number(createdRows[0]?.total_created || 0),
      },
    },
    upcomingDeadlines,
    overdueTasks,
    notice:
      'Workload and activity indicators only — created and assigned task counts do not represent an employee performance rating.',
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getClientAnalytics = async (agencyId, actor, query = {}) => {
  const windowBounds = resolveDateWindow(query);

  if (query.client_id) {
    const detail = await getClientAnalyticsById(
      agencyId,
      BigInt(query.client_id),
      actor,
      query
    );
    return {
      scope: detail.scope,
      clients: [detail.clientAnalytics],
      pagination: {
        total: 1,
        page: 1,
        limit: query.limit || 20,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      },
      definitions: detail.definitions,
    };
  }

  const clientWhere = {
    ...buildAccessibleClientsWhere(agencyId, actor),
    ...(query.search
      ? { name: { contains: query.search, mode: 'insensitive' } }
      : {}),
  };

  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;

  const [clients, total] = await Promise.all([
    prisma.clients.findMany({
      where: clientWhere,
      select: {
        id: true,
        name: true,
        status: true,
        owner: { select: { id: true, name: true } },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take: limit,
    }),
    prisma.clients.count({ where: clientWhere }),
  ]);

  if (clients.length === 0) {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      scope: actor?.role === ROLES.EMPLOYEE ? 'client_scoped' : 'agency',
      clients: [],
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
      definitions: getMetricDefinitions(windowBounds),
    };
  }

  const scope = await resolveAnalyticsScope(agencyId, actor);
  const clientIdsSql = sqlBigIntArray(clients.map((c) => c.id));
  const taskVisSql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      start_date: query.start_date,
      end_date: query.end_date,
      due_soon_days: query.due_soon_days,
      status: query.status,
      priority: query.priority,
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const clientAggRows = await prisma.$queryRaw`
    SELECT
      t.client_id::text AS client_id,
      COUNT(DISTINCT t.id)::int AS total_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'done')::int AS completed_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'in_progress')::int AS in_progress_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'todo')::int AS pending_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date)::int AS overdue_tasks,
      COUNT(DISTINCT t.id) FILTER (WHERE t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date AND t.due_date <= ${windowBounds.dueSoonEndIso}::date)::int AS due_soon_tasks
    FROM tasks t
    INNER JOIN clients c ON c.id = t.client_id AND c.agency_id = t.agency_id
    WHERE ${taskVisSql}
      AND t.client_id = ANY(${clientIdsSql})
    GROUP BY t.client_id
  `;

  const aggMap = new Map(clientAggRows.map((r) => [r.client_id, r]));

  const items = clients.map((client) => {
    const cid = client.id.toString();
    const row = aggMap.get(cid) || {};
    const totalTasks = Number(row.total_tasks || 0);
    const completedTasks = Number(row.completed_tasks || 0);
    return {
      client_id: cid,
      name: client.name,
      status: client.status,
      owner: client.owner
        ? { id: client.owner.id.toString(), name: client.owner.name }
        : null,
      totalTasks,
      completedTasks,
      pendingTasks: Number(row.pending_tasks || 0),
      inProgressTasks: Number(row.in_progress_tasks || 0),
      overdueTasks: Number(row.overdue_tasks || 0),
      dueSoonTasks: Number(row.due_soon_tasks || 0),
      completionRate:
        totalTasks === 0
          ? 0
          : Number(((completedTasks / totalTasks) * 100).toFixed(1)),
    };
  });

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    scope: actor?.role === ROLES.EMPLOYEE ? 'client_scoped' : 'agency',
    clients: items,
    pagination: {
      total,
      page,
      limit,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getClientAnalyticsById = async (agencyId, clientId, actor, query = {}) => {
  const resolved = await resolveClientAccess(agencyId, clientId, actor, {
    requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
  });

  const ownerRow = resolved.client.owner_user_id
    ? await prisma.users.findFirst({
        where: { id: resolved.client.owner_user_id, agency_id: agencyId },
        select: { id: true, name: true },
      })
    : null;

  const windowBounds = resolveDateWindow(query);
  const scope = await resolveAnalyticsScope(agencyId, actor);

  const clientTaskSummarySql = await validateAndBuildTaskFiltersSql(
    agencyId,
    actor,
    scope,
    {
      ...query,
      client_id: clientId.toString(),
    },
    windowBounds,
    { applyCreatedDateRange: true }
  );

  const upcomingWhereSql = Prisma.sql`${clientTaskSummarySql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date >= ${windowBounds.todayIso}::date`;
  const overdueWhereSql = Prisma.sql`${clientTaskSummarySql} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < ${windowBounds.todayIso}::date`;

  const [metrics, upcomingDeadlines, overdueTasks] = await Promise.all([
    queryTaskSummaryMetrics(agencyId, clientTaskSummarySql, windowBounds),
    queryPaginatedTaskRows(agencyId, upcomingWhereSql, {
      page: query.page || 1,
      limit: Math.min(query.limit || 10, 50),
      orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
    }),
    queryPaginatedTaskRows(agencyId, overdueWhereSql, {
      page: 1,
      limit: Math.min(query.limit || 10, 50),
      orderSql: Prisma.sql`t.due_date ASC, t.id DESC`,
    }),
  ]);

  return {
    scope: actor?.role === ROLES.EMPLOYEE ? 'client_scoped' : 'agency',
    clientAnalytics: {
      client_id: resolved.client.id.toString(),
      name: resolved.client.name,
      status: resolved.client.status,
      effectiveAccessLevel: resolved.effectiveAccessLevel,
      owner: ownerRow
        ? { id: ownerRow.id.toString(), name: ownerRow.name }
        : null,
      totalTasks: metrics.summary.totalTasks,
      completedTasks: metrics.summary.completedTasks,
      pendingTasks: metrics.summary.pendingTasks,
      inProgressTasks: metrics.summary.inProgressTasks,
      overdueTasks: metrics.summary.overdueTasks,
      dueSoonTasks: metrics.summary.dueSoonTasks,
      completionRate: metrics.summary.completionRate,
      avgCompletionHours: metrics.summary.avgCompletionHours,
      completedSampleSize: metrics.summary.completedSampleSize,
    },
    summary: metrics.summary,
    statusDistribution: metrics.statusDistribution,
    priorityDistribution: metrics.priorityDistribution,
    upcomingDeadlines,
    overdueTasks,
    definitions: getMetricDefinitions(windowBounds),
  };
};

const getAnalyticsFilterOptions = async (agencyId, actor) => {
  const scope = await resolveAnalyticsScope(agencyId, actor);

  const [departments, teams, clients, employees] = await Promise.all([
    prisma.departments.findMany({
      where: {
        agency_id: agencyId,
        status: 'ACTIVE',
        ...(scope.permittedDepartmentIds !== null
          ? { id: { in: scope.permittedDepartmentIds } }
          : {}),
      },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.teams.findMany({
      where: {
        agency_id: agencyId,
        status: 'ACTIVE',
        departments: { status: 'ACTIVE' },
        ...(scope.permittedTeamIds !== null
          ? { id: { in: scope.permittedTeamIds } }
          : {}),
      },
      select: { id: true, name: true, department_id: true },
      orderBy: [{ name: 'asc' }],
    }),
    prisma.clients.findMany({
      where: buildAccessibleClientsWhere(agencyId, actor),
      select: { id: true, name: true, status: true },
      orderBy: [{ name: 'asc' }],
    }),
    actor?.role === ROLES.VIEWER
      ? Promise.resolve([])
      : prisma.agency_memberships.findMany({
          where: {
            agency_id: agencyId,
            status: MEMBERSHIP_STATUSES.ACTIVE,
            ...(scope.permittedEmployeeIds !== null
              ? { user_id: { in: scope.permittedEmployeeIds } }
              : {}),
          },
          select: {
            user_id: true,
            role: true,
            users: { select: { name: true } },
          },
          orderBy: [{ users: { name: 'asc' } }],
        }),
  ]);

  return {
    scope: scope.scopeType,
    departments: departments.map((d) => ({
      id: d.id.toString(),
      name: d.name,
    })),
    teams: teams.map((t) => ({
      id: t.id.toString(),
      name: t.name,
      department_id: t.department_id.toString(),
    })),
    clients: clients.map((c) => ({
      id: c.id.toString(),
      name: c.name,
      status: c.status,
    })),
    employees: employees.map((e) => ({
      id: e.user_id.toString(),
      name: e.users.name,
      role: e.role,
    })),
  };
};

export {
  getAgencyOverviewAnalytics,
  getTaskPerformanceAnalytics,
  getDepartmentAnalytics,
  getDepartmentAnalyticsById,
  getTeamAnalytics,
  getTeamAnalyticsById,
  getEmployeeAnalytics,
  getEmployeeAnalyticsById,
  getClientAnalytics,
  getClientAnalyticsById,
  getAnalyticsFilterOptions,
};
