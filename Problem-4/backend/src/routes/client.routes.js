import express from 'express';
const router = express.Router();

import {
  getClients,
  getArchivedClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
  restoreClient,
} from '../controllers/client.controller.js';

import authenticate from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';

import {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
} from '../validations/client.validation.js';

router.use(authenticate, requireVerifiedEmail);

router.get(
  '/clients',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  validate(listClientsQuerySchema, 'query'),
  getClients
);

router.get(
  '/clients/archived',
  authorizePermissions(PERMISSION_KEYS.CLIENT_ARCHIVED_READ),
  validate(listClientsQuerySchema, 'query'),
  getArchivedClients
);

router.get(
  '/clients/:clientId',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getClientById
);

router.post(
  '/clients',
  authorizePermissions(PERMISSION_KEYS.CLIENT_CREATE),
  validate(createClientSchema),
  createClient
);

router.patch(
  '/clients/:clientId',
  authorizePermissions(PERMISSION_KEYS.CLIENT_UPDATE),
  validate(updateClientSchema),
  updateClient
);

router.patch(
  '/clients/:clientId/archive',
  authorizePermissions(PERMISSION_KEYS.CLIENT_ARCHIVE),
  archiveClient
);

router.patch(
  '/clients/:clientId/restore',
  authorizePermissions(PERMISSION_KEYS.CLIENT_RESTORE),
  restoreClient
);

export default router;
