
const clientService = require('../services/client.service');

const getClients = async (req, res, next) => {
  try {
    const agencyId = BigInt(req.params.agencyId);

    const clients = await clientService.getClients(agencyId);

    res.status(200).json({
      success: true,
      count: clients.length,
      data: clients.map((client) => ({
        ...client,
        id: client.id.toString(),
        agency_id: client.agency_id.toString(),
      })),
    });
  } catch (error) {
    next(error);
  }
};

const createClient = async (req, res, next) => {
  try {
    const agencyId = BigInt(req.params.agencyId);

    const client = await clientService.createClient(
      agencyId,
      req.body
    );

    res.status(201).json({
      success: true,
      message: 'Client created successfully',
      data: {
        ...client,
        id: client.id.toString(),
        agency_id: client.agency_id.toString(),
      },
    });
  } catch (error) {
    next(error);
  }
};


module.exports = {
  getClients,
  createClient
};
