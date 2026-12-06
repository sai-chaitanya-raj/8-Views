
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

module.exports = {
  getClients,
};
