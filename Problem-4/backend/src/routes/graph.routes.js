import express from 'express';
const router = express.Router();

import {
  getOverview,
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
} from '../validations/graph.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/overview',
  authorizePermissions(PERMISSION_KEYS.GRAPH_READ),
  validate(graphOverviewQuerySchema, 'query'),
  getOverview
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
