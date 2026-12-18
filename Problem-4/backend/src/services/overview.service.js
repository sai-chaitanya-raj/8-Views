import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES } from '../config/permissions.js';

const getClientOverview = async (agencyId, clientId, actor = null) => {
  const isEmployee = actor?.role === ROLES.EMPLOYEE;
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  return prisma.$transaction(
    async (tx) => {
      const client = await tx.clients.findFirst({
        where: {
          id: clientId,
          agency_id: agencyId,
          archived_at: null,
        },
        select: {
          id: true,
          agency_id: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          created_at: true,
          updated_at: true,
        },
      });

      if (!client) {
        throw createHttpError(404, 'Client not found');
      }

      if (isEmployee) {
        const assigned = await tx.tasks.findFirst({
          where: {
            agency_id: agencyId,
            client_id: clientId,
            assigned_to: actor.userId,
          },
          select: { id: true },
        });
        if (!assigned) {
          throw createHttpError(
            403,
            'You can only access clients with tasks assigned to you'
          );
        }
      }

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
                  role: true,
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
