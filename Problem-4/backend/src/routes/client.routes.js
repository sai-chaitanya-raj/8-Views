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
import {
  getClientNotes,
  getClientNoteById,
  createClientNote,
  updateClientNote,
  deleteClientNote,
  getClientActivity,
  getClientOverview,
} from '../controllers/workspace.controller.js';
import {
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
} from '../controllers/clientAccess.controller.js';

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
import {
  createNoteSchema,
  updateNoteSchema,
  listNotesQuerySchema,
  listActivityQuerySchema,
} from '../validations/workspace.validation.js';
import {
  setClientOwnerSchema,
  grantClientAccessSchema,
  updateClientAccessSchema,
  assignClientTeamSchema,
  listClientAccessQuerySchema,
  listOwnedClientsQuerySchema,
  listAccessibleClientsQuerySchema,
} from '../validations/clientAccess.validation.js';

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
  '/clients/owned',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  validate(listOwnedClientsQuerySchema, 'query'),
  getOwnedClients
);

router.get(
  '/clients/accessible',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  validate(listAccessibleClientsQuerySchema, 'query'),
  getAccessibleClients
);

router.get(
  '/clients/:clientId',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getClientById
);

router.get(
  '/clients/:clientId/owner',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getClientOwner
);

router.put(
  '/clients/:clientId/owner',
  authorizePermissions(PERMISSION_KEYS.CLIENT_OWNERSHIP_MANAGE),
  validate(setClientOwnerSchema),
  setClientOwner
);

router.patch(
  '/clients/:clientId/owner',
  authorizePermissions(PERMISSION_KEYS.CLIENT_OWNERSHIP_MANAGE),
  validate(setClientOwnerSchema),
  setClientOwner
);

router.delete(
  '/clients/:clientId/owner',
  authorizePermissions(PERMISSION_KEYS.CLIENT_OWNERSHIP_MANAGE),
  removeClientOwner
);

router.get(
  '/clients/:clientId/my-access',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getMyClientAccess
);

router.get(
  '/clients/:clientId/access',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  validate(listClientAccessQuerySchema, 'query'),
  getClientAccessUsers
);

router.post(
  '/clients/:clientId/access',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_ACCESS_MANAGE,
    PERMISSION_KEYS.CLIENT_SCOPED_MANAGE
  ),
  validate(grantClientAccessSchema),
  grantClientAccess
);

router.patch(
  '/clients/:clientId/access/:userId',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_ACCESS_MANAGE,
    PERMISSION_KEYS.CLIENT_SCOPED_MANAGE
  ),
  validate(updateClientAccessSchema),
  updateClientAccessLevel
);

router.delete(
  '/clients/:clientId/access/:userId',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_ACCESS_MANAGE,
    PERMISSION_KEYS.CLIENT_SCOPED_MANAGE
  ),
  revokeClientAccess
);

router.get(
  '/clients/:clientId/teams',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getClientTeams
);

router.post(
  '/clients/:clientId/teams',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_TEAM_ASSIGN,
    PERMISSION_KEYS.CLIENT_SCOPED_MANAGE
  ),
  validate(assignClientTeamSchema),
  assignTeamToClient
);

router.delete(
  '/clients/:clientId/teams/:teamId',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_TEAM_ASSIGN,
    PERMISSION_KEYS.CLIENT_SCOPED_MANAGE
  ),
  removeTeamFromClient
);

router.get(
  '/clients/:clientId/overview',
  authorizePermissions(PERMISSION_KEYS.CLIENT_READ),
  getClientOverview
);

router.post(
  '/clients',
  authorizePermissions(PERMISSION_KEYS.CLIENT_CREATE),
  validate(createClientSchema),
  createClient
);

router.patch(
  '/clients/:clientId',
  authorizePermissions(
    PERMISSION_KEYS.CLIENT_UPDATE,
    PERMISSION_KEYS.CLIENT_SCOPED_EDIT
  ),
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

router.get(
  '/clients/:clientId/notes',
  authorizePermissions(PERMISSION_KEYS.NOTE_READ),
  validate(listNotesQuerySchema, 'query'),
  getClientNotes
);

router.get(
  '/clients/:clientId/notes/:noteId',
  authorizePermissions(PERMISSION_KEYS.NOTE_READ),
  getClientNoteById
);

router.post(
  '/clients/:clientId/notes',
  authorizePermissions(PERMISSION_KEYS.NOTE_CREATE),
  validate(createNoteSchema),
  createClientNote
);

router.patch(
  '/clients/:clientId/notes/:noteId',
  authorizePermissions(
    PERMISSION_KEYS.NOTE_UPDATE_ANY,
    PERMISSION_KEYS.NOTE_UPDATE_OWN
  ),
  validate(updateNoteSchema),
  updateClientNote
);

router.delete(
  '/clients/:clientId/notes/:noteId',
  authorizePermissions(
    PERMISSION_KEYS.NOTE_DELETE_ANY,
    PERMISSION_KEYS.NOTE_DELETE_OWN
  ),
  deleteClientNote
);

router.get(
  '/clients/:clientId/activity',
  authorizePermissions(PERMISSION_KEYS.ACTIVITY_READ),
  validate(listActivityQuerySchema, 'query'),
  getClientActivity
);

export default router;
