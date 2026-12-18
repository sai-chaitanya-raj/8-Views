import { parseId } from '../utils/parseId.js';
import * as analyticsService from '../services/analytics.service.js';

const getValidatedQuery = (req) => req.validatedQuery || req.query;

const getAgencyOverview = async (req, res, next) => {
  try {
    const data = await analyticsService.getAgencyOverviewAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getTaskPerformance = async (req, res, next) => {
  try {
    const data = await analyticsService.getTaskPerformanceAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getDepartmentsAnalytics = async (req, res, next) => {
  try {
    const data = await analyticsService.getDepartmentAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getDepartmentAnalyticsById = async (req, res, next) => {
  try {
    const departmentId = parseId(req.params.departmentId, 'departmentId');
    const data = await analyticsService.getDepartmentAnalyticsById(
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

const getTeamsAnalytics = async (req, res, next) => {
  try {
    const data = await analyticsService.getTeamAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getTeamAnalyticsById = async (req, res, next) => {
  try {
    const teamId = parseId(req.params.teamId, 'teamId');
    const data = await analyticsService.getTeamAnalyticsById(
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

const getEmployeesAnalytics = async (req, res, next) => {
  try {
    const data = await analyticsService.getEmployeeAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getEmployeeAnalyticsById = async (req, res, next) => {
  try {
    const userId = parseId(req.params.userId, 'userId');
    const data = await analyticsService.getEmployeeAnalyticsById(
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

const getClientsAnalytics = async (req, res, next) => {
  try {
    const data = await analyticsService.getClientAnalytics(
      req.user.agencyId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getClientAnalyticsById = async (req, res, next) => {
  try {
    const clientId = parseId(req.params.clientId, 'clientId');
    const data = await analyticsService.getClientAnalyticsById(
      req.user.agencyId,
      clientId,
      req.user,
      getValidatedQuery(req)
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getFilterOptions = async (req, res, next) => {
  try {
    const data = await analyticsService.getAnalyticsFilterOptions(
      req.user.agencyId,
      req.user
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export {
  getAgencyOverview,
  getTaskPerformance,
  getDepartmentsAnalytics,
  getDepartmentAnalyticsById,
  getTeamsAnalytics,
  getTeamAnalyticsById,
  getEmployeesAnalytics,
  getEmployeeAnalyticsById,
  getClientsAnalytics,
  getClientAnalyticsById,
  getFilterOptions,
};
