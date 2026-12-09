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

import {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
} from '../validations/client.validation.js';

router.use(authenticate);

router.get('/clients', validate(listClientsQuerySchema, 'query'), getClients);

router.get('/clients/:clientId', getClientById);

router.post('/clients', validate(createClientSchema), createClient);

router.patch('/clients/:clientId', validate(updateClientSchema), updateClient);

router.patch('/clients/:clientId/archive', archiveClient);

export default router;
