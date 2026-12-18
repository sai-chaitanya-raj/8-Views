import prisma from '../lib/prisma.js';
import { ROLES, CLIENT_ACCESS_LEVELS } from '../config/permissions.js';
import { resolveClientAccess } from './clientPolicy.service.js';
import { enrichClientsWithAccessMetadata } from './clientAccess.service.js';

const getClientOverview = async (agencyId, clientId, actor = null) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  return prisma.$transaction(
    async (tx) => {
      const resolvedAccess = await resolveClientAccess(
        agencyId,
        clientId,
        actor,
        {
          tx,
          requiredLevel: CLIENT_ACCESS_LEVELS.VIEW,
        }
      );

      const enrichedList = await enrichClientsWithAccessMetadata(
        agencyId,
        [resolvedAccess.client],
        actor,
        tx
      );
      const client = enrichedList[0];

      const taskWhere = {
        agency_id: agencyId,
        client_id: clientId,
        ...(isEmployee ? { assigned_to: actor.userId } : {}),
      };

      const activityWhere = {
        agency_id: agencyId,
        client_id: clientId,
        ...(isEmployee
          ? {
              AND: [
                {
                  OR: [
                    { category: { not: 'task' } },
                    { actor_id: actor.userId },
                    {
                      metadata: {
                        path: ['assigneeId'],
                        equals: actor.userId.toString(),
                      },
                    },
                    {
                      metadata: {
                        path: ['previousAssigneeId'],
                        equals: actor.userId.toString(),
                      },
                    },
                  ],
                },
              ],
            }
          : {}),
      };

      const [statusGroups, overdueCount, upcomingTasks, recentActivity] =
        await Promise.all([
          tx.tasks.groupBy({
            by: ['status'],
            where: taskWhere,
            _count: { _all: true },
          }),
          tx.tasks.count({
            where: {
              ...taskWhere,
              status: { not: 'done' },
              due_date: { lt: todayUtc },
            },
          }),
          tx.tasks.findMany({
            where: {
              ...taskWhere,
              status: { not: 'done' },
              due_date: { gte: todayUtc },
            },
            select: {
              id: true,
              title: true,
              due_date: true,
              priority: true,
              status: true,
              assigned_to: true,
              users_tasks_assigned_to_agency_idTousers: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
            orderBy: [{ due_date: 'asc' }, { id: 'asc' }],
            take: 5,
          }),
          tx.activity_logs.findMany({
            where: activityWhere,
            select: {
              id: true,
              agency_id: true,
              client_id: true,
              actor_id: true,
              actor_name: true,
              action: true,
              category: true,
              entity_type: true,
              entity_id: true,
              description: true,
              metadata: true,
              created_at: true,
              users: {
                select: {
                  id: true,
                  name: true,
                  agency_memberships: {
                    select: {
                      role: true,
                    },
                  },
                },
              },
            },
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
            take: 5,
          }),
        ]);

      const countsByStatus = new Map(
        statusGroups.map((row) => [row.status, row._count._all])
      );

      const pending = countsByStatus.get('todo') || 0;
      const inProgress = countsByStatus.get('in_progress') || 0;
      const completed = countsByStatus.get('done') || 0;
      const total = pending + inProgress + completed;
      const completionPercentage =
        total === 0 ? 0 : Number(((completed / total) * 100).toFixed(1));

      return {
        client,
        statistics: {
          total,
          completed,
          pending,
          inProgress,
          overdue: overdueCount,
          completionPercentage,
        },
        upcomingDeadlines: upcomingTasks,
        recentActivity,
        taskScope: isEmployee ? 'assigned_to_me' : 'all_client_tasks',
      };
    },
    { isolationLevel: 'RepeatableRead' }
  );
};

export { getClientOverview };
