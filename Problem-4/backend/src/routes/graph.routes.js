import express from 'express';
const router = express.Router();

import {
  getOverview,
  getOrganizationOverview,
  expandDepartment,
  expandTeam,
  expandEmployee,
  getNode,
  getNodeNeighbors,
  getNodeDetails,
} from '../controllers/graph.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';
import {
  graphOverviewQuerySchema,
  graphNeighborsQuerySchema,
  orgGraphOverviewQuerySchema,
  orgExpandQuerySchema,
} from '../validations/graph.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/overview',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(graphOverviewQuerySchema, 'query'),
  getOverview
);

router.get(
  '/organization/overview',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(orgGraphOverviewQuerySchema, 'query'),
  getOrganizationOverview
);

router.get(
  '/organization/departments/:departmentId/expand',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(orgExpandQuerySchema, 'query'),
  expandDepartment
);

router.get(
  '/organization/teams/:teamId/expand',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(orgExpandQuerySchema, 'query'),
  expandTeam
);

router.get(
  '/organization/employees/:userId/expand',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(orgExpandQuerySchema, 'query'),
  expandEmployee
);

router.get(
  '/nodes/:nodeId',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  getNode
);

router.get(
  '/nodes/:nodeId/neighbors',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(graphNeighborsQuerySchema, 'query'),
  getNodeNeighbors
);

router.get(
  '/nodes/:nodeId/details',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  getNodeDetails
);

export default router;
