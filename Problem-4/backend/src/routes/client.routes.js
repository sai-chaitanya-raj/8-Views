import express from 'express';
const router = express.Router();

import {
  getClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
} from '../controllers/client.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';

import {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
} from '../validations/client.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/clients',
  authorizeRoles(...PERMISSIONS.CLIENTS_READ),
  validate(listClientsQuerySchema, 'query'),
  getClients
);

router.get(
  '/clients/:clientId',
  authorizeRoles(...PERMISSIONS.CLIENTS_READ),
  getClientById
);

router.post(
  '/clients',
  authorizeRoles(...PERMISSIONS.CLIENTS_WRITE),
  validate(createClientSchema),
  createClient
);

router.patch(
  '/clients/:clientId',
  authorizeRoles(...PERMISSIONS.CLIENTS_WRITE),
  validate(updateClientSchema),
  updateClient
);

router.patch(
  '/clients/:clientId/archive',
  authorizeRoles(...PERMISSIONS.CLIENTS_ARCHIVE),
  archiveClient
);

export default router;
