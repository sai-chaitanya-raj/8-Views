import express from 'express';
const router = express.Router();

import {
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
} from '../controllers/analytics.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';
import { analyticsQuerySchema } from '../validations/analytics.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/filters',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  getFilterOptions
);

router.get(
  '/agency',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_AGENCY_READ),
  validate(analyticsQuerySchema, 'query'),
  getAgencyOverview
);

router.get(
  '/performance',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getTaskPerformance
);

router.get(
  '/departments',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getDepartmentsAnalytics
);

router.get(
  '/departments/:departmentId',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getDepartmentAnalyticsById
);

router.get(
  '/teams',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getTeamsAnalytics
);

router.get(
  '/teams/:teamId',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getTeamAnalyticsById
);

router.get(
  '/employees',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getEmployeesAnalytics
);

router.get(
  '/employees/:userId',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getEmployeeAnalyticsById
);

router.get(
  '/clients',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getClientsAnalytics
);

router.get(
  '/clients/:clientId',
  authorizePermissions(PERMISSION_KEYS.ANALYTICS_READ),
  validate(analyticsQuerySchema, 'query'),
  getClientAnalyticsById
);

export default router;
