import prisma from '../lib/prisma.js';
import { ROLES, MEMBERSHIP_STATUSES, PERMISSION_KEYS, hasPermission } from '../config/permissions.js';
import { buildAccessibleClientsWhere } from './clientPolicy.service.js';
import {
  buildAccessibleTasksWhere,
  hydrateTaskTeamsMap,
} from './taskAssignment.service.js';

const getKanbanBoard = async (agencyId, actor, filters = {}) => {
  const {
    search,
    status,
    priority,
    assigned_to: assignedTo,
    client_id: clientId,
    team_id: teamId,
    page = 1,
    limit = 200,
  } = filters;

  const isEmployee = actor?.role === ROLES.EMPLOYEE;

  const where = {
    ...buildAccessibleTasksWhere(agencyId, actor),
  };

  if (!isEmployee) {
    if (assignedTo === 'unassigned') {
      where.assigned_to = null;
    } else if (assignedTo) {
      where.assigned_to = BigInt(assignedTo);
    }
  } else if (assignedTo === actor.userId?.toString()) {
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

  if (status) {
    where.status = status;
  }

  if (priority) {
    where.priority = priority;
  }

  if (search) {
    where.title = {
      contains: search,
      mode: 'insensitive',
    };
  }

  const skip = (page - 1) * limit;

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

  const [tasks, totalCount, filterClients, filterMemberships, filterTeams] =
    await Promise.all([
      prisma.tasks.findMany({
        where,
        select: {
          id: true,
          agency_id: true,
          client_id: true,
          assigned_to: true,
          created_by: true,
          title: true,
          description: true,
          due_date: true,
          status: true,
          priority: true,
          created_at: true,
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
          task_dependencies_task_dependencies_task_id_agency_idTotasks: {
            select: {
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
      prisma.clients.findMany({
        where: clientFilterWhere,
        select: {
          id: true,
          name: true,
          status: true,
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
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

  const teamsMap = await hydrateTaskTeamsMap(
    agencyId,
    tasks.map((t) => t.id)
  );

  const formattedTasks = tasks.map((task) => {
    const {
      clients,
      users_tasks_assigned_to_agency_idTousers: assignee,
      task_dependencies_task_dependencies_task_id_agency_idTotasks: rawDeps,
      ...scalarTask
    } = task;

    return {
      ...scalarTask,
      client: clients,
      assignee: assignee || null,
      teams: teamsMap.get(task.id.toString()) || [],
      dependencies: (rawDeps || []).map(
        (d) => d.tasks_task_dependencies_depends_on_task_id_agency_idTotasks
      ),
    };
  });

  const canMoveAny = hasPermission(actor?.role, PERMISSION_KEYS.TASK_UPDATE_ALL);
  const canMoveOwn = hasPermission(
    actor?.role,
    PERMISSION_KEYS.TASK_UPDATE_OWN_STATUS
  );

  return {
    tasks: formattedTasks,
    pagination: {
      total: totalCount,
      page,
      limit,
      hasMore: skip + formattedTasks.length < totalCount,
    },
    filterOptions: {
      clients: filterClients,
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
      priorities: ['high', 'medium', 'low'],
      statuses: ['todo', 'in_progress', 'done'],
    },
    permissions: {
      role: actor?.role,
      canMoveTasks: canMoveAny || canMoveOwn,
      canMoveAllTasks: canMoveAny,
      canFilterByAssignee: !isEmployee,
    },
  };
};

export { getKanbanBoard };
