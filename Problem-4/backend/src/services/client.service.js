
const prisma = require('../lib/prisma');

const getClients = async (agencyId) => {
  return prisma.clients.findMany({
    where: {
      agency_id: agencyId,
      archived_at: null,
    },
    orderBy: {
      created_at: 'desc',
    },
  });
};
const createClient = async (agencyId, clientData) => {
  const agency = await prisma.agencies.findUnique({
    where: {
      id: agencyId,
    },
  });

  if (!agency) {
    const error = new Error('Agency not found');
    error.statusCode = 404;
    throw error;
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
module.exports = {
  getClients,
  createClient,
};
