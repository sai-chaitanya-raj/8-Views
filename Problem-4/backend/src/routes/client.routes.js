const express = require('express');
const router = express.Router();

const {
  getClients,
  getClientById,
  createClient,
  updateClient,
  archiveClient,
} = require('../controllers/client.controller');

const authenticate = require('../middleware/auth.middleware');
const validate = require('../middleware/validate.middleware');

const {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
} = require('../validations/client.validation');

router.use(authenticate);

// GET all active clients for authenticated agency
router.get('/clients', validate(listClientsQuerySchema, 'query'), getClients);

// GET single active client for authenticated agency
router.get('/clients/:clientId', getClientById);

// CREATE a new client for authenticated agency
router.post('/clients', validate(createClientSchema), createClient);

// UPDATE client details or status
router.patch('/clients/:clientId', validate(updateClientSchema), updateClient);

// ARCHIVE a client (soft archive, hidden from active lists)
router.patch('/clients/:clientId/archive', archiveClient);

module.exports = router;
