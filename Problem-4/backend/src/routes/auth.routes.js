import express from 'express';
const router = express.Router();

import {
  register,
  login,
  getMe,
  getAgencyUsers,
} from '../controllers/auth.controller.js';
import validate from '../middleware/validate.middleware.js';
import authenticate from '../middleware/auth.middleware.js';
import {
  registerSchema,
  loginSchema,
} from '../validations/auth.validation.js';

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.get('/me', authenticate, getMe);
router.get('/users', authenticate, getAgencyUsers);

export default router;
