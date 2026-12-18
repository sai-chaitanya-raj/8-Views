import { parseId } from '../utils/parseId.js';
import * as graphService from '../services/graph.service.js';

const getValidatedQuery = (req) => req.validatedQuery || req.query;

const getOverview = async (req, res, next) => {
  try {
    const data = await graphService.getGraphOverview(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getOrganizationOverview = async (req, res, next) => {
  try {
    const data = await graphService.getOrganizationGraphOverview(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const expandDepartment = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const data = await graphService.expandOrganizationDepartment(
      req.user.agencyId,
      departmentId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const expandTeam = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const data = await graphService.expandOrganizationTeam(
      req.user.agencyId,
      teamId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const expandEmployee = async (req, res, next) => {
  try {
    const userId = parseId(req.params.userId, 'userId');
    const data = await graphService.expandOrganizationEmployee(
      req.user.agencyId,
      userId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNode = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNode(
      req.user.agencyId,
      req.params.nodeId,
      req.user
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNodeNeighbors = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNodeNeighbors(
      req.user.agencyId,
      req.params.nodeId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getNodeDetails = async (req, res, next) => {
  try {
    const data = await graphService.getGraphNodeDetails(
      req.user.agencyId,
      req.params.nodeId,
      req.user
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export {
  getOverview,
  getOrganizationOverview,
  expandDepartment,
  expandTeam,
  expandEmployee,
  getNode,
  getNodeNeighbors,
  getNodeDetails,
};
