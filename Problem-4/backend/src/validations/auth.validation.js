import { z } from 'zod';
import { ROLE_LIST, MEMBERSHIP_STATUSES } from '../config/permissions.js';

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

  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, 'Email cannot exceed 255 characters')
    .pipe(z.email('Please provide a valid email address')),

  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(100, 'Password cannot exceed 100 characters'),
});

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Please provide a valid email address')),

  password: z.string().min(1, 'Password is required'),

  agencyId: z
    .string()
    .regex(/^[1-9]\d*$/, 'agencyId must be a positive integer')
    .optional(),
});

const createAgencyUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Full name is required')
    .max(150, 'Name cannot exceed 150 characters'),

  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, 'Email cannot exceed 255 characters')
    .pipe(z.email('Please provide a valid email address')),

  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(100, 'Password cannot exceed 100 characters'),

  role: z.enum(ROLE_LIST).default('EMPLOYEE'),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(ROLE_LIST),
});

const updateMemberStatusSchema = z.object({
  status: z.enum([MEMBERSHIP_STATUSES.ACTIVE, MEMBERSHIP_STATUSES.SUSPENDED]),
});

const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, 'Email cannot exceed 255 characters')
    .pipe(z.email('Please provide a valid email address')),

  agencyId: z
    .string()
    .regex(/^[1-9]\d*$/, 'agencyId must be a positive integer')
    .optional(),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Invalid password reset token'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(100, 'Password cannot exceed 100 characters')
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/\d/, 'Password must contain at least one number'),
});

const verifyEmailSchema = z.object({
  token: z.string().trim().min(10, 'Invalid email verification token'),
});

const resendVerificationSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(255, 'Email cannot exceed 255 characters')
    .pipe(z.email('Please provide a valid email address'))
    .optional(),

  agencyId: z
    .string()
    .regex(/^[1-9]\d*$/, 'agencyId must be a positive integer')
    .optional(),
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
