
const express = require('express');
const router = express.Router();

const { getClients } = require('../controllers/client.controller');

// GET all active clients for an agency
router.get('/agencies/:agencyId/clients', getClients);

module.exports = router;
