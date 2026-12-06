
const prisma = require('../lib/prisma');
const { createHttpError } = require('../utils/parseId');

const findActiveClientOrThrow = async (agencyId, clientId) => {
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

  return client;
};

const getClients = async (agencyId, { search, status } = {}) => {
  const where = {
    agency_id: agencyId,
    archived_at: null,
  };

  if (search) {
    where.name = {
      contains: search,
      mode: 'insensitive',
    };
  }

  if (status) {
    where.status = status;
  }

  return prisma.clients.findMany({
    where,
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
  });
};

const getClientById = async (agencyId, clientId) => {
  return findActiveClientOrThrow(agencyId, clientId);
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
  await findActiveClientOrThrow(agencyId, clientId);

  const data = {
    updated_at: new Date(),
  };

  if (clientData.name !== undefined) data.name = clientData.name;
  if (clientData.email !== undefined) data.email = clientData.email || null;
  if (clientData.phone !== undefined) data.phone = clientData.phone || null;
  if (clientData.status !== undefined) data.status = clientData.status;

  return prisma.clients.update({
    where: { id: clientId },
    data,
  });
};

const archiveClient = async (agencyId, clientId) => {
  await findActiveClientOrThrow(agencyId, clientId);

  const now = new Date();
  return prisma.clients.update({
    where: { id: clientId },
    data: {
      archived_at: now,
      updated_at: now,
    },
  });
};

module.exports = {
  getClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
  findActiveClientOrThrow,
};
