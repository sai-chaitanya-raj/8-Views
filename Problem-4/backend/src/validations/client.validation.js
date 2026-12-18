import { z } from 'zod';
import {
  optionalEmailSchema,
  optionalPhoneSchema,
  positiveBigIntStringSchema,
} from './common.js';

const createClientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Client name is required')
    .max(150, 'Client name cannot exceed 150 characters'),

  email: optionalEmailSchema,

  phone: optionalPhoneSchema,

  status: z.enum(['active', 'paused']).default('active'),
});

const updateClientSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Client name is required')
      .max(150, 'Client name cannot exceed 150 characters')
      .optional(),

    email: optionalEmailSchema,

    phone: optionalPhoneSchema,

    status: z.enum(['active', 'paused']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const listClientsQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(150, 'Search query cannot exceed 150 characters')
    .optional(),

  status: z
    .enum(['active', 'paused'], {
      message: 'Invalid status filter: must be active or paused',
    })
    .optional(),

  owner_user_id: positiveBigIntStringSchema('owner_user_id').optional(),

  unassigned: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),

  page: z
    .string()
    .regex(/^[1-9]\d{0,6}$/, 'page must be a positive integer')
    .transform(Number)
    .refine((val) => val >= 1 && val <= 100000, {
      message: 'page must be between 1 and 100000',
    })
    .optional()
    .default(1),

  limit: z
    .string()
    .regex(/^[1-9]\d{0,2}$/, 'limit must be a positive integer')
    .transform(Number)
    .refine((val) => val >= 1 && val <= 100, {
      message: 'limit must be between 1 and 100',
    })
    .optional()
    .default(20),
});

export {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
};
