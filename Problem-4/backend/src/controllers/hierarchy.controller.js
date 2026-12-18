import * as hierarchyService from '../services/hierarchy.service.js';
import { parseId } from '../utils/parseId.js';
import { getClientIp, getUserAgent } from '../utils/securityLogger.js';

const buildContext = (req) => ({
  ipAddress: getClientIp(req),
  userAgent: getUserAgent(req),
});

const getOrganizationHierarchy = async (req, res, next) => {
  try {
    const result = await hierarchyService.getOrganizationHierarchy(
      req.user.agencyId,
      req.validatedQuery || {},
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

const getDepartmentHierarchy = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const result = await hierarchyService.getDepartmentHierarchy(
      req.user.agencyId,
      departmentId,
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

const getTeamHierarchy = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const result = await hierarchyService.getTeamHierarchy(
      req.user.agencyId,
      teamId,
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

const getUserHierarchyProfile = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const profile = await hierarchyService.getUserHierarchyProfile(
      req.user.agencyId,
      targetUserId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (error) {
    next(error);
  }
};

const getDirectManager = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const manager = await hierarchyService.getDirectManager(
      req.user.agencyId,
      targetUserId,
      req.user
    );

    res.status(200).json({
      success: true,
      data: manager,
    });
  } catch (error) {
    next(error);
  }
};

const getDirectReports = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const result = await hierarchyService.getDirectReports(
      req.user.agencyId,
      targetUserId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.reports.length,
      pagination: result.pagination,
      data: result.reports,
    });
  } catch (error) {
    next(error);
  }
};

const getAncestors = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const result = await hierarchyService.getAncestorsAndChain(
      req.user.agencyId,
      targetUserId,
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.ancestors.length,
      data: result.ancestors,
    });
  } catch (error) {
    next(error);
  }
};

const getReportingChain = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const result = await hierarchyService.getAncestorsAndChain(
      req.user.agencyId,
      targetUserId,
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.chain.length,
      data: result.chain,
    });
  } catch (error) {
    next(error);
  }
};

const getDescendants = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const result = await hierarchyService.getDescendants(
      req.user.agencyId,
      targetUserId,
      req.validatedQuery || {},
      req.user
    );

    res.status(200).json({
      success: true,
      count: result.descendants.length,
      truncated: result.truncated,
      data: result.descendants,
    });
  } catch (error) {
    next(error);
  }
};

const assignManager = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const managerUserId = parseId(req.body.manager_user_id, 'manager_user_id');

    const updated = await hierarchyService.assignOrChangeManager(
      req.user.agencyId,
      targetUserId,
      managerUserId,
      req.user,
      buildContext(req),
      { requireUnassigned: true }
    );

    res.status(201).json({
      success: true,
      message: 'Reporting manager assigned successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const changeManager = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const managerUserId =
      req.body.manager_user_id === null
        ? null
        : parseId(req.body.manager_user_id, 'manager_user_id');

    const updated = await hierarchyService.assignOrChangeManager(
      req.user.agencyId,
      targetUserId,
      managerUserId,
      req.user,
      buildContext(req),
      { requireUnassigned: false }
    );

    res.status(200).json({
      success: true,
      message:
        managerUserId === null
          ? 'Reporting relationship removed successfully'
          : 'Reporting manager updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const removeManager = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const updated = await hierarchyService.removeReportingManager(
      req.user.agencyId,
      targetUserId,
      req.user,
      buildContext(req)
    );

    res.status(200).json({
      success: true,
      message: 'Reporting relationship removed successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const updateJobTitle = async (req, res, next) => {
  try {
    const targetUserId = parseId(req.params.userId, 'userId');
    const updated = await hierarchyService.updateJobTitle(
      req.user.agencyId,
      targetUserId,
      req.body.job_title,
      req.user,
      buildContext(req)
    );

    res.status(200).json({
      success: true,
      message: 'Job title updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const reassignReports = async (req, res, next) => {
  try {
    const fromUserId = parseId(req.body.from_user_id, 'from_user_id');
    const toUserId =
      req.body.to_user_id === null
        ? null
        : parseId(req.body.to_user_id, 'to_user_id');

    const result = await hierarchyService.reassignDirectReports(
      req.user.agencyId,
      fromUserId,
      toUserId,
      req.user,
      buildContext(req)
    );

    res.status(200).json({
      success: true,
      message: 'Direct reports reassigned successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export {
  getOrganizationHierarchy,
  getDepartmentHierarchy,
  getTeamHierarchy,
  getUserHierarchyProfile,
  getDirectManager,
  getDirectReports,
  getAncestors,
  getReportingChain,
  getDescendants,
  assignManager,
  changeManager,
  removeManager,
  updateJobTitle,
  reassignReports,
};
