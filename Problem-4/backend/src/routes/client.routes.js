const express = require('express');
const router = express.Router();

const {
  getClients,
  createClient,
} = require('../controllers/client.controller');

const validate = require('../middleware/validate.middleware');

const {
  createClientSchema,
} = require('../validations/client.validation');

// GET all active clients
router.get('/agencies/:agencyId/clients', getClients);

// CREATE a new client
router.post(
  '/agencies/:agencyId/clients',
  validate(createClientSchema),
  createClient
);

module.exports = router;    
