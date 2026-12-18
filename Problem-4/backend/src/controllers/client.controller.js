import * as clientService from '../services/client.service.js';
import { parseId } from '../utils/parseId.js';

const serializeClient = (client) => ({
  ...client,
  id: client.id.toString(),
  agency_id: client.agency_id.toString(),
  owner_user_id: client.owner_user_id ? client.owner_user_id.toString() : null,
});

const getClients = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const { search, status, page, limit, owner_user_id, unassigned } =
      req.validatedQuery || {};

    const result = await clientService.getClients(
      agencyId,
      {
        search: search || undefined,
        status: status || undefined,
        owner_user_id: owner_user_id || undefined,
        unassigned: Boolean(unassigned),
        page,
        limit,
      },
      req.user
    );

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

const getArchivedClients = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const { search, status, page, limit } = req.validatedQuery || {};

    const result = await clientService.getArchivedClients(agencyId, {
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
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.getClientById(
      agencyId,
      clientId,
      req.user
    );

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
    const agencyId = req.user.agencyId;

    const client = await clientService.createClient(agencyId, req.body, req.user);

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
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.updateClient(
      agencyId,
      clientId,
      req.body,
      req.user
    );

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
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.archiveClient(
      agencyId,
      clientId,
      req.user
    );

    res.status(200).json({
      success: true,
      message: 'Client archived successfully',
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

const restoreClient = async (req, res, next) => {
  try {
    const agencyId = req.user.agencyId;
    const clientId = parseId(req.params.clientId, 'clientId');

    const client = await clientService.restoreClient(
      agencyId,
      clientId,
      req.user
    );

    res.status(200).json({
      success: true,
      message: 'Client restored successfully',
      data: serializeClient(client),
    });
  } catch (error) {
    next(error);
  }
};

export {
  getClients,
  getArchivedClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
  restoreClient,
};
