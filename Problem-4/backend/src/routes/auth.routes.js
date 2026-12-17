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
  verifyEmail,
  resendVerification,
} from '../controllers/auth.controller.js';
import validate from '../middleware/validate.middleware.js';
import authenticate from '../middleware/auth.middleware.js';
import { authorizePermissions } from '../middleware/rbac.middleware.js';
import { requireVerifiedEmail } from '../middleware/verified.middleware.js';
import {
  loginRateLimiter,
  passwordResetRateLimiter,
  verifyResendRateLimiter,
} from '../middleware/rateLimit.middleware.js';
import { PERMISSION_KEYS } from '../config/permissions.js';
import {
  registerSchema,
  loginSchema,
  createAgencyUserSchema,
  updateMemberRoleSchema,
  updateMemberStatusSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../validations/auth.validation.js';

router.post('/register', validate(registerSchema), register);
router.post('/login', loginRateLimiter, validate(loginSchema), login);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/logout-all', authenticate, logoutAll);
router.post(
  '/forgot-password',
  passwordResetRateLimiter,
  validate(forgotPasswordSchema),
  forgotPassword
);
router.post(
  '/reset-password',
  passwordResetRateLimiter,
  validate(resetPasswordSchema),
  resetPassword
);
router.post('/verify-email', validate(verifyEmailSchema), verifyEmail);
router.post(
  '/resend-verification',
  verifyResendRateLimiter,
  validate(resendVerificationSchema),
  resendVerification
);
router.get('/me', authenticate, getMe);
router.get(
  '/users',
  authenticate,
  requireVerifiedEmail,
  authorizePermissions(PERMISSION_KEYS.TEAM_READ),
  getAgencyUsers
);
router.post(
  '/users',
  authenticate,
  requireVerifiedEmail,
  authorizePermissions(PERMISSION_KEYS.TEAM_INVITE),
  validate(createAgencyUserSchema),
  createAgencyUser
);
router.patch(
  '/users/:userId/role',
  authenticate,
  requireVerifiedEmail,
  authorizePermissions(PERMISSION_KEYS.TEAM_ROLE_UPDATE),
  validate(updateMemberRoleSchema),
  updateMemberRole
);
router.patch(
  '/users/:userId/status',
  authenticate,
  requireVerifiedEmail,
  authorizePermissions(PERMISSION_KEYS.TEAM_SUSPEND),
  validate(updateMemberStatusSchema),
  updateMemberStatus
);

export default router;
