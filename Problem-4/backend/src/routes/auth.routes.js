import express from 'express';
const router = express.Router();

import {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  getMe,
  getAgencyUsers,
  createAgencyUser,
  updateMemberRole,
  updateMemberStatus,
  forgotPassword,
  resetPassword,
} from '../controllers/auth.controller.js';
import validate from '../middleware/validate.middleware.js';
import authenticate from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';
import {
  registerSchema,
  loginSchema,
  createAgencyUserSchema,
  updateMemberRoleSchema,
  updateMemberStatusSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validations/auth.validation.js';

router.post('/register', validate(registerSchema), register);
router.post('/login', validate(loginSchema), login);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/logout-all', authenticate, logoutAll);
router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);
router.get('/me', authenticate, getMe);
router.get(
  '/users',
  authenticate,
  authorizeRoles(...PERMISSIONS.USERS_READ),
  getAgencyUsers
);
router.post(
  '/users',
  authenticate,
  authorizeRoles(...PERMISSIONS.USERS_MANAGE),
  validate(createAgencyUserSchema),
  createAgencyUser
);
router.patch(
  '/users/:userId/role',
  authenticate,
  authorizeRoles(...PERMISSIONS.USERS_MANAGE),
  validate(updateMemberRoleSchema),
  updateMemberRole
);
router.patch(
  '/users/:userId/status',
  authenticate,
  authorizeRoles(...PERMISSIONS.USERS_MANAGE),
  validate(updateMemberStatusSchema),
  updateMemberStatus
);

export default router;
