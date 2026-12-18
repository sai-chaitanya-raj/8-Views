import { z } from 'zod';
import { ROLE_LIST, MEMBERSHIP_STATUSES } from '../config/permissions.js';
import {
  emailSchema,
  strongPasswordSchema,
  positiveBigIntStringSchema,
} from './common.js';

const registerSchema = z.object({
  agencyName: z
    .string()
    .trim()
    .min(1, 'Agency name is required')
    .max(150, 'Agency name cannot exceed 150 characters'),

  name: z
    .string()
    .trim()
    .min(1, 'Full name is required')
    .max(150, 'Name cannot exceed 150 characters'),

  email: emailSchema,

  password: strongPasswordSchema,
});

const loginSchema = z.object({
  email: emailSchema,

  password: z
    .string()
    .min(1, 'Password is required')
    .max(100, 'Password cannot exceed 100 characters'),

  agencyId: positiveBigIntStringSchema('agencyId').optional(),
});

const createAgencyUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Full name is required')
    .max(150, 'Name cannot exceed 150 characters'),

  email: emailSchema,

  password: strongPasswordSchema,

  role: z.enum(ROLE_LIST).default('EMPLOYEE'),
});

const updateMemberRoleSchema = z
  .object({
    role: z.enum(ROLE_LIST),
  })
  .strict();

const updateMemberStatusSchema = z
  .object({
    status: z.enum([MEMBERSHIP_STATUSES.ACTIVE, MEMBERSHIP_STATUSES.SUSPENDED]),
  })
  .strict();

const forgotPasswordSchema = z.object({
  email: emailSchema,

  agencyId: positiveBigIntStringSchema('agencyId').optional(),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Invalid password reset token').max(512),
  password: strongPasswordSchema,
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(10, 'Invalid email verification token').max(512),
});

const resendVerificationSchema = z.object({
  email: emailSchema.optional(),

  agencyId: positiveBigIntStringSchema('agencyId').optional(),
});

export {
  registerSchema,
  loginSchema,
  createAgencyUserSchema,
  updateMemberRoleSchema,
  updateMemberStatusSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
};
