import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES } from '../config/permissions.js';

const assertActiveClientReadable = async (agencyId, clientId, actor = null) => {
  const client = await prisma.clients.findFirst({
    where: {
      id: clientId,
      agency_id: agencyId,
      archived_at: null,
    },
    select: { id: true },
  });

  if (!client) {
    throw createHttpError(404, 'Client not found');
  }

  if (actor?.role === ROLES.EMPLOYEE) {
    const assignedTask = await prisma.tasks.findFirst({
      where: {
        agency_id: agencyId,
        client_id: clientId,
        assigned_to: actor.userId,
      },
      select: { id: true },
    });
    if (!assignedTask) {
      throw createHttpError(
        403,
        'You can only access clients with tasks assigned to you'
      );
    }
  }

  return client;
};

const resolveActorSnapshot = async (tx, agencyId, actor) => {
  if (!actor?.userId) {
    return {
      actorId: null,
      actorName: 'System',
    };
  }
  if (actor.userName) {
    return {
      actorId: actor.userId,
      actorName: actor.userName,
    };
  }
  const user = await tx.users.findFirst({
    where: { id: actor.userId, agency_id: agencyId },
    select: { name: true },
  });
  return {
    actorId: actor.userId,
    actorName: user?.name || 'Agency Member',
  };
};

const recordActivity = async (
  tx,
  {
    agencyId,
    clientId,
    actor = null,
    action,
    category,
    entityType,
    entityId = null,
    description,
    metadata = null,
  }
) => {
  const { actorId, actorName } = await resolveActorSnapshot(
    tx,
    agencyId,
    actor
  );

  return tx.activity_logs.create({
    data: {
      agency_id: agencyId,
      client_id: clientId,
      actor_id: actorId,
      actor_name: actorName,
      action,
      category,
      entity_type: entityType,
      entity_id: entityId !== null && entityId !== undefined ? BigInt(entityId) : null,
      description: String(description).slice(0, 500),
      metadata: metadata || undefined,
    },
  });
};

const recordActivityBatch = async (tx, agencyId, actor, entries) => {
  if (!entries || entries.length === 0) return;
  const { actorId, actorName } = await resolveActorSnapshot(
    tx,
    agencyId,
    actor
  );

  await tx.activity_logs.createMany({
    data: entries.map((entry) => ({
      agency_id: agencyId,
      client_id: entry.clientId,
      actor_id: actorId,
      actor_name: actorName,
      action: entry.action,
      category: entry.category,
      entity_type: entry.entityType,
      entity_id:
        entry.entityId !== null && entry.entityId !== undefined
          ? BigInt(entry.entityId)
          : null,
      description: String(entry.description).slice(0, 500),
      metadata: entry.metadata || undefined,
    })),
  });
};

const listClientActivity = async (
  agencyId,
  clientId,
  { category = 'all', page = 1, limit = 15 } = {},
  actor = null
) => {
  await assertActiveClientReadable(agencyId, clientId, actor);

  const where = {
    agency_id: agencyId,
    client_id: clientId,
  };

  if (category && category !== 'all') {
    where.category = category;
  }

  if (actor?.role === ROLES.EMPLOYEE) {
    const empIdStr = actor.userId.toString();
    where.AND = [
      {
        OR: [
          { category: { not: 'task' } },
          { actor_id: actor.userId },
          { metadata: { path: ['assigneeId'], equals: empIdStr } },
          { metadata: { path: ['previousAssigneeId'], equals: empIdStr } },
        ],
      },
    ];
  }

  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    prisma.activity_logs.findMany({
      where,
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
      skip,
      take: limit,
    }),
    prisma.activity_logs.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    activities: logs,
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

export { recordActivity, recordActivityBatch, listClientActivity };
