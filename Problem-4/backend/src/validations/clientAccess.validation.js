import { z } from 'zod';
import { positiveBigIntStringSchema } from './common.js';
import { CLIENT_ACCESS_LEVEL_LIST } from '../config/permissions.js';

const nullablePositiveIdSchema = (label) =>
  z.union([positiveBigIntStringSchema(label), z.null()]);

const setClientOwnerSchema = z
  .object({
    owner_user_id: nullablePositiveIdSchema('owner_user_id'),
  })
  .strict();

const grantClientAccessSchema = z
  .object({
    user_id: positiveBigIntStringSchema('user_id'),
    access_level: z.enum(CLIENT_ACCESS_LEVEL_LIST).default('VIEW'),
  })
  .strict();

const updateClientAccessSchema = z
  .object({
    access_level: z.enum(CLIENT_ACCESS_LEVEL_LIST),
  })
  .strict();

const assignClientTeamSchema = z
  .object({
    team_id: positiveBigIntStringSchema('team_id'),
  })
  .strict();

const pageQuerySchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/, 'page must be a positive integer')
  .transform(Number)
  .refine((val) => val >= 1 && val <= 100000, {
    message: 'page must be between 1 and 100000',
  })
  .optional()
  .default(1);

const limitQuerySchema = z
  .string()
  .regex(/^[1-9]\d{0,2}$/, 'limit must be a positive integer')
  .transform(Number)
  .refine((val) => val >= 1 && val <= 100, {
    message: 'limit must be between 1 and 100',
  })
  .optional()
  .default(20);

const listClientAccessQuerySchema = z
  .object({
    status: z.enum(['ACTIVE', 'REVOKED', 'ALL']).optional().default('ACTIVE'),
    page: pageQuerySchema,
    limit: limitQuerySchema,
  })
  .strict();

const listOwnedClientsQuerySchema = z
  .object({
    user_id: positiveBigIntStringSchema('user_id').optional(),
    unassigned: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    search: z.string().trim().max(150).optional(),
    status: z.enum(['active', 'paused']).optional(),
    page: pageQuerySchema,
    limit: limitQuerySchema,
  })
  .strict();

const listAccessibleClientsQuerySchema = z
  .object({
    user_id: positiveBigIntStringSchema('user_id').optional(),
    search: z.string().trim().max(150).optional(),
    status: z.enum(['active', 'paused']).optional(),
    page: pageQuerySchema,
    limit: limitQuerySchema,
  })
  .strict();

const listTeamClientsQuerySchema = z
  .object({
    search: z.string().trim().max(150).optional(),
    page: pageQuerySchema,
    limit: limitQuerySchema,
  })
  .strict();

export {
  setClientOwnerSchema,
  grantClientAccessSchema,
  updateClientAccessSchema,
  assignClientTeamSchema,
  listClientAccessQuerySchema,
  listOwnedClientsQuerySchema,
  listAccessibleClientsQuerySchema,
  listTeamClientsQuerySchema,
};
