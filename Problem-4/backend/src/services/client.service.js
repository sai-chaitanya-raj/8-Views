
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES } from '../config/permissions.js';
import { recordActivity, recordActivityBatch } from './activity.service.js';

const findClientOrThrow = async (agencyId, clientId) => {
  const client = await prisma.clients.findFirst({
    where: {
      id: clientId,
      agency_id: agencyId,
    },
  });

  if (!client) {
    throw createHttpError(404, 'Client not found');
  }

  return client;
};

const findActiveClientOrThrow = async (agencyId, clientId, actor = null) => {
  const client = await prisma.clients.findFirst({
    where: {
      id: clientId,
      agency_id: agencyId,
      archived_at: null,
    },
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

const listClientsByArchiveState = async (
  agencyId,
  archived,
  { search, status, page = 1, limit = 20 } = {},
  actor = null
) => {
  const where = {
    agency_id: agencyId,
    archived_at: archived ? { not: null } : null,
  };

  if (!archived && actor?.role === ROLES.EMPLOYEE) {
    where.tasks = {
      some: {
        agency_id: agencyId,
        assigned_to: actor.userId,
      },
    };
  }

  if (search) {
    where.name = {
      contains: search,
      mode: 'insensitive',
    };
  }

  if (status) {
    where.status = status;
  }

  const skip = (page - 1) * limit;

  const [clients, total] = await Promise.all([
    prisma.clients.findMany({
      where,
      orderBy: archived
        ? [{ archived_at: 'desc' }, { id: 'desc' }]
        : [{ created_at: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.clients.count({ where }),
  ]);

  let enrichedClients = clients;
  if (!archived && actor?.role === ROLES.EMPLOYEE && clients.length > 0) {
    const taskCounts = await prisma.tasks.groupBy({
      by: ['client_id'],
      where: {
        agency_id: agencyId,
        client_id: { in: clients.map((c) => c.id) },
        assigned_to: actor.userId,
      },
      _count: { _all: true },
    });
    const countMap = new Map(
      taskCounts.map((row) => [row.client_id.toString(), row._count._all])
    );
    enrichedClients = clients.map((client) => ({
      ...client,
      assigned_task_count: countMap.get(client.id.toString()) || 0,
    }));
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    clients: enrichedClients,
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

const getClients = async (agencyId, filters = {}, actor = null) => {
  return listClientsByArchiveState(agencyId, false, filters, actor);
};

const getArchivedClients = async (agencyId, filters = {}) => {
  return listClientsByArchiveState(agencyId, true, filters);
};

const getClientById = async (agencyId, clientId, actor = null) => {
  return findActiveClientOrThrow(agencyId, clientId, actor);
};

const createClient = async (agencyId, clientData, actor = null) => {
  return prisma.$transaction(async (tx) => {
    const agency = await tx.agencies.findUnique({
      where: {
        id: agencyId,
      },
    });

    if (!agency) {
      throw createHttpError(404, 'Agency not found');
    }

    const created = await tx.clients.create({
      data: {
        agency_id: agencyId,
        name: clientData.name,
        email: clientData.email || null,
        phone: clientData.phone || null,
        status: clientData.status,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId: created.id,
      actor,
      action: 'CLIENT_CREATED',
      category: 'client',
      entityType: 'client',
      entityId: created.id,
      description: `Created client "${created.name}"`,
      metadata: {
        status: created.status,
      },
    });

    return created;
  });
};

const updateClient = async (agencyId, clientId, clientData, actor = null) => {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM clients WHERE id = ${clientId} AND agency_id = ${agencyId} FOR UPDATE`;

    const existing = await tx.clients.findFirst({
      where: {
        id: clientId,
        agency_id: agencyId,
      },
    });

    if (!existing) {
      throw createHttpError(404, 'Client not found');
    }

    if (existing.archived_at) {
      throw createHttpError(400, 'Cannot edit an archived client');
    }

    const data = {
      updated_at: new Date(),
    };

    if (clientData.name !== undefined) data.name = clientData.name;
    if (clientData.email !== undefined) data.email = clientData.email || null;
    if (clientData.phone !== undefined) data.phone = clientData.phone || null;
    if (clientData.status !== undefined) data.status = clientData.status;

    const updated = await tx.clients.update({
      where: { id_agency_id: { id: clientId, agency_id: agencyId } },
      data,
    });

    const activityEntries = [];

    if (clientData.status !== undefined && clientData.status !== existing.status) {
      activityEntries.push({
        clientId,
        action: 'CLIENT_STATUS_CHANGED',
        category: 'client',
        entityType: 'client',
        entityId: clientId,
        description: `Changed client status from ${existing.status} to ${updated.status}`,
        metadata: {
          previousStatus: existing.status,
          newStatus: updated.status,
        },
      });
    }

    const changedFields = [];
    if (clientData.name !== undefined && clientData.name !== existing.name) {
      changedFields.push('name');
    }
    if (clientData.email !== undefined && (clientData.email || null) !== existing.email) {
      changedFields.push('email');
    }
    if (clientData.phone !== undefined && (clientData.phone || null) !== existing.phone) {
      changedFields.push('phone');
    }

    if (changedFields.length > 0) {
      activityEntries.push({
        clientId,
        action: 'CLIENT_UPDATED',
        category: 'client',
        entityType: 'client',
        entityId: clientId,
        description: `Updated client details (${changedFields.join(', ')})`,
        metadata: {
          changedFields,
        },
      });
    }

    await recordActivityBatch(tx, agencyId, actor, activityEntries);

    return updated;
  });
};

const archiveClient = async (agencyId, clientId, actor = null) => {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.clients.findFirst({
      where: { id: clientId, agency_id: agencyId },
    });

    if (!existing) {
      throw createHttpError(404, 'Client not found');
    }

    if (existing.archived_at) {
      throw createHttpError(400, 'Client is already archived');
    }

    const now = new Date();
    const updated = await tx.clients.update({
      where: { id_agency_id: { id: clientId, agency_id: agencyId } },
      data: {
        archived_at: now,
        updated_at: now,
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_ARCHIVED',
      category: 'client',
      entityType: 'client',
      entityId: clientId,
      description: `Archived client "${existing.name}"`,
    });

    return updated;
  });
};

const restoreClient = async (agencyId, clientId, actor = null) => {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.clients.findFirst({
      where: { id: clientId, agency_id: agencyId },
    });

    if (!existing) {
      throw createHttpError(404, 'Client not found');
    }

    if (!existing.archived_at) {
      throw createHttpError(400, 'Client is not archived');
    }

    const updated = await tx.clients.update({
      where: { id_agency_id: { id: clientId, agency_id: agencyId } },
      data: {
        archived_at: null,
        updated_at: new Date(),
      },
    });

    await recordActivity(tx, {
      agencyId,
      clientId,
      actor,
      action: 'CLIENT_RESTORED',
      category: 'client',
      entityType: 'client',
      entityId: clientId,
      description: `Restored client "${existing.name}"`,
    });

    return updated;
  });
};

export {
  getClients,
  getArchivedClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
  restoreClient,
  findClientOrThrow,
  findActiveClientOrThrow,
};
