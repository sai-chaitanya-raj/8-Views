import * as clientAccessService from '../services/clientAccess.service.js';
import { parseId } from '../utils/parseId.js';
import { getClientIp } from '../utils/securityLogger.js';

const serializeClientRecord = (client) => ({
  ...client,
  id: client.id.toString(),
  agency_id: client.agency_id.toString(),
  owner_user_id: client.owner_user_id ? client.owner_user_id.toString() : null,
});

const getClientOwner = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await clientAccessService.getClientOwner(
      req.user.agencyId,
      clientId,
      req.user
    );
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const setClientOwner = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await clientAccessService.setClientOwner(
      req.user.agencyId,
      clientId,
      req.body.owner_user_id,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(200).json({
      success: true,
      message:
        result.owner_user_id === null
          ? 'Client primary owner removed'
          : 'Client primary owner updated',
      data: {
        client: serializeClientRecord(result.client),
        owner_user_id: result.owner_user_id,
        owner: result.owner,
      },
    });
  } catch (error) {
    next(error);
  }
};

const removeClientOwner = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await clientAccessService.setClientOwner(
      req.user.agencyId,
      clientId,
      null,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(200).json({
      success: true,
      message: 'Client primary owner removed',
      data: {
        client: serializeClientRecord(result.client),
        owner_user_id: null,
        owner: null,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getOwnedClients = async (req, res, next) => {
  try {
    const q = req.validatedQuery || {};
    const result = await clientAccessService.listOwnedClients(
      req.user.agencyId,
      req.user,
      {
        userId: q.user_id,
        unassigned: Boolean(q.unassigned),
        search: q.search,
        status: q.status,
        page: q.page,
        limit: q.limit,
      }
    );
    res.status(200).json({
      success: true,
      count: result.clients.length,
      pagination: result.pagination,
      data: result.clients.map(serializeClientRecord),
    });
  } catch (error) {
    next(error);
  }
};

const getAccessibleClients = async (req, res, next) => {
  try {
    const q = req.validatedQuery || {};
    const result = await clientAccessService.listAccessibleClientsForUser(
      req.user.agencyId,
      req.user,
      {
        userId: q.user_id,
        search: q.search,
        status: q.status,
        page: q.page,
        limit: q.limit,
      }
    );
    res.status(200).json({
      success: true,
      count: result.clients.length,
      pagination: result.pagination,
      data: result.clients.map(serializeClientRecord),
    });
  } catch (error) {
    next(error);
  }
};

const getMyClientAccess = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const result = await clientAccessService.getMyClientAccess(
      req.user.agencyId,
      clientId,
      req.user
    );
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getClientAccessUsers = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const q = req.validatedQuery || {};
    const result = await clientAccessService.listClientAccessUsers(
      req.user.agencyId,
      clientId,
      req.user,
      {
        status: q.status,
        page: q.page,
        limit: q.limit,
      }
    );
    res.status(200).json({
      success: true,
      count: result.memberships.length,
      pagination: result.pagination,
      my_access: result.my_access,
      data: result.memberships,
    });
  } catch (error) {
    next(error);
  }
};

const grantClientAccess = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const membership = await clientAccessService.grantClientAccess(
      req.user.agencyId,
      clientId,
      req.body,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(201).json({
      success: true,
      message: 'Client access granted successfully',
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};

const updateClientAccessLevel = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const targetUserId = parseId(req.params.userId, 'userId');
    const membership = await clientAccessService.updateClientAccessLevel(
      req.user.agencyId,
      clientId,
      targetUserId,
      req.body.access_level,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(200).json({
      success: true,
      message: 'Client access level updated successfully',
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};

const revokeClientAccess = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const targetUserId = parseId(req.params.userId, 'userId');
    const result = await clientAccessService.revokeClientAccess(
      req.user.agencyId,
      clientId,
      targetUserId,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(200).json({
      success: true,
      message: 'Client access revoked successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getClientTeams = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const teams = await clientAccessService.listClientTeams(
      req.user.agencyId,
      clientId,
      req.user
    );
    res.status(200).json({
      success: true,
      count: teams.length,
      data: teams,
    });
  } catch (error) {
    next(error);
  }
};

const assignTeamToClient = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const teamId = parseId(req.body.team_id, 'team_id');
    const assignment = await clientAccessService.assignTeamToClient(
      req.user.agencyId,
      clientId,
      teamId,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(201).json({
      success: true,
      message: 'Team assigned to client successfully',
      data: assignment,
    });
  } catch (error) {
    next(error);
  }
};

const removeTeamFromClient = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const teamId = parseId(req.params.teamId, 'teamId');
    const result = await clientAccessService.removeTeamFromClient(
      req.user.agencyId,
      clientId,
      teamId,
      req.user,
      { ipAddress: getClientIp(req) }
    );
    res.status(200).json({
      success: true,
      message: 'Team removed from client successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getTeamClients = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const q = req.validatedQuery || {};
    const result = await clientAccessService.listTeamClients(
      req.user.agencyId,
      teamId,
      req.user,
      {
        search: q.search,
        page: q.page,
        limit: q.limit,
      }
    );
    res.status(200).json({
      success: true,
      team: result.team,
      count: result.clients.length,
      pagination: result.pagination,
      data: result.clients.map(serializeClientRecord),
    });
  } catch (error) {
    next(error);
  }
};

export {
  getClientOwner,
  setClientOwner,
  removeClientOwner,
  getOwnedClients,
  getAccessibleClients,
  getMyClientAccess,
  getClientAccessUsers,
  grantClientAccess,
  updateClientAccessLevel,
  revokeClientAccess,
  getClientTeams,
  assignTeamToClient,
  removeTeamFromClient,
  getTeamClients,
};
