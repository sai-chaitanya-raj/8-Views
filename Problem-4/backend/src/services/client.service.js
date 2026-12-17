
import prisma from '../lib/prisma.js';
import { createHttpError } from '../utils/parseId.js';
import { ROLES } from '../config/permissions.js';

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

const createClient = async (agencyId, clientData) => {
  const agency = await prisma.agencies.findUnique({
    where: {
      id: agencyId,
    },
  });

  if (!agency) {
    throw createHttpError(404, 'Agency not found');
  }

  return prisma.clients.create({
    data: {
      agency_id: agencyId,
      name: clientData.name,
      email: clientData.email || null,
      phone: clientData.phone || null,
      status: clientData.status,
    },
  });
};

const updateClient = async (agencyId, clientId, clientData) => {
  const existing = await findClientOrThrow(agencyId, clientId);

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

  return prisma.clients.update({
    where: { id_agency_id: { id: clientId, agency_id: agencyId } },
    data,
  });
};

const archiveClient = async (agencyId, clientId) => {
  const existing = await findClientOrThrow(agencyId, clientId);

  if (existing.archived_at) {
    throw createHttpError(400, 'Client is already archived');
  }

  const now = new Date();
  return prisma.clients.update({
    where: { id_agency_id: { id: clientId, agency_id: agencyId } },
    data: {
      archived_at: now,
      updated_at: now,
    },
  });
};

const restoreClient = async (agencyId, clientId) => {
  const existing = await findClientOrThrow(agencyId, clientId);

  if (!existing.archived_at) {
    throw createHttpError(400, 'Client is not archived');
  }

  return prisma.clients.update({
    where: { id_agency_id: { id: clientId, agency_id: agencyId } },
    data: {
      archived_at: null,
      updated_at: new Date(),
    },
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
