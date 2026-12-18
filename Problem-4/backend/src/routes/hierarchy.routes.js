import express from 'express';
const router = express.Router();

import {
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
} from '../controllers/hierarchy.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';

import {
  assignManagerSchema,
  changeManagerSchema,
  updateJobTitleSchema,
  reassignReportsSchema,
  hierarchyTreeQuerySchema,
  directReportsQuerySchema,
  descendantsQuerySchema,
} from '../validations/hierarchy.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/tree',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  validate(hierarchyTreeQuerySchema, 'query'),
  getOrganizationHierarchy
);

router.get(
  '/departments/:departmentId',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ, PERMISSION_KEYS.DEPARTMENT_READ),
  getDepartmentHierarchy
);

router.get(
  '/teams/:teamId',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ, PERMISSION_KEYS.ORG_TEAM_READ),
  getTeamHierarchy
);

router.get(
  '/users/:userId',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  getUserHierarchyProfile
);

router.get(
  '/users/:userId/manager',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  getDirectManager
);

router.get(
  '/users/:userId/reports',
  authorizePermissions(PERMISSION_KEYS.DIRECT_REPORTS_READ, PERMISSION_KEYS.HIERARCHY_READ),
  validate(directReportsQuerySchema, 'query'),
  getDirectReports
);

router.get(
  '/users/:userId/ancestors',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  getAncestors
);

router.get(
  '/users/:userId/chain',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  getReportingChain
);

router.get(
  '/users/:userId/descendants',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_READ),
  validate(descendantsQuerySchema, 'query'),
  getDescendants
);

router.post(
  '/users/:userId/manager',
  authorizePermissions(
    PERMISSION_KEYS.REPORTING_MANAGER_ASSIGN,
    PERMISSION_KEYS.HIERARCHY_MANAGE
  ),
  validate(assignManagerSchema),
  assignManager
);

router.patch(
  '/users/:userId/manager',
  authorizePermissions(
    PERMISSION_KEYS.REPORTING_MANAGER_CHANGE,
    PERMISSION_KEYS.HIERARCHY_MANAGE
  ),
  validate(changeManagerSchema),
  changeManager
);

router.delete(
  '/users/:userId/manager',
  authorizePermissions(
    PERMISSION_KEYS.REPORTING_MANAGER_REMOVE,
    PERMISSION_KEYS.HIERARCHY_MANAGE
  ),
  removeManager
);

router.patch(
  '/users/:userId/job-title',
  authorizePermissions(PERMISSION_KEYS.HIERARCHY_MANAGE),
  validate(updateJobTitleSchema),
  updateJobTitle
);

router.post(
  '/reassign-reports',
  authorizePermissions(
    PERMISSION_KEYS.REPORTING_MANAGER_CHANGE,
    PERMISSION_KEYS.HIERARCHY_MANAGE
  ),
  validate(reassignReportsSchema),
  reassignReports
);

export default router;
