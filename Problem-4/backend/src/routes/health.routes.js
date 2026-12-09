
import express from 'express';
const router = express.Router();

import { getHealth } from '../controllers/health.controller.js';

router.get('/', getHealth);

export default router;
