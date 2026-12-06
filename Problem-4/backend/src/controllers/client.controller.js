
const clientService = require('../services/client.service');
const { parseId } = require('../utils/parseId');

const serializeClient = (client) => ({
  ...client,
  id: client.id.toString(),
  agency_id: client.agency_id.toString(),
});

const getClients = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const { search, status, page, limit } = req.validatedQuery || {};

    const result = await clientService.getClients(agencyId, {
      search: search || undefined,
      status: status || undefined,
      page,
      limit,
    });

    res.status(200).json({
      success: true,
      count: result.clients.length,
      pagination: result.pagination,
      data: result.clients.map(serializeClient),
    });
  } catch (error) {
    next(error);
  }
};

const getClientById = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.getClientById(agencyId, clientId);

    res.status(200).json({
      success: true,
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

const createClient = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');

    const client = await clientService.createClient(
      agencyId,
      req.body
    );

    res.status(201).json({
      success: true,
      message: 'Client created successfully',
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

const updateClient = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.updateClient(agencyId, clientId, req.body);

    res.status(200).json({
      success: true,
      message: 'Client updated successfully',
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

const archiveClient = async (req, res, next) => {
  try {
    const agencyId = parseId(req.params.agencyId, 'agencyId');
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.archiveClient(agencyId, clientId);

    res.status(200).json({
      success: true,
      message: 'Client archived successfully',
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
};
