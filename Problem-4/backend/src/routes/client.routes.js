const express = require('express');
const router = express.Router();

const {
  getClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
} = require('../controllers/client.controller');

const validate = require('../middleware/validate.middleware');

const {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
} = require('../validations/client.validation');

// GET all active clients (supports ?search=, ?status=, ?page=, ?limit=)
router.get(
  '/agencies/:agencyId/clients',
  validate(listClientsQuerySchema, 'query'),
  getClients
);

// GET single active client
router.get('/agencies/:agencyId/clients/:clientId', getClientById);

// CREATE a new client
router.post(
  '/agencies/:agencyId/clients',
  validate(createClientSchema),
  createClient
);

// UPDATE client details or status
router.patch(
  '/agencies/:agencyId/clients/:clientId',
  validate(updateClientSchema),
  updateClient
);

// ARCHIVE a client (soft archive, hidden from active lists)
router.patch('/agencies/:agencyId/clients/:clientId/archive', archiveClient);

module.exports = router;
