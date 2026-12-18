import { z } from 'zod';
import { positiveBigIntStringSchema } from './common.js';
import { ROLE_LIST, MEMBERSHIP_STATUSES } from '../config/permissions.js';

const nullablePositiveIdSchema = (label) =>
  z.union([positiveBigIntStringSchema(label), z.null()]);

const pageQuerySchema = z
  .string()
  .regex(/^[1-9]\d{0,5}$/, 'page must be a positive integer')
  .transform(Number)
  .refine((val) => val >= 1 && val <= 100000, {
    message: 'page must be between 1 and 100000',
  })
  .optional()
  .default(1);

const limitQuerySchema = (defaultLimit = 20, maxLimit = 100) =>
  z
    .string()
    .regex(/^[1-9]\d{0,3}$/, 'limit must be a positive integer')
    .transform(Number)
    .refine((val) => val >= 1 && val <= maxLimit, {
      message: `limit must be between 1 and ${maxLimit}`,
    })
    .optional()
    .default(defaultLimit);

const assignManagerSchema = z
  .object({
    manager_user_id: positiveBigIntStringSchema('manager_user_id'),
  })
  .strict();

const changeManagerSchema = z
  .object({
    manager_user_id: nullablePositiveIdSchema('manager_user_id'),
  })
  .strict();

const updateJobTitleSchema = z
  .object({
    job_title: z
      .union([
        z
          .string({ error: 'Job title must be a string' })
          .trim()
          .max(150, 'Job title cannot exceed 150 characters'),
        z.null(),
      ])
      .transform((val) => (val === '' ? null : val)),
  })
  .strict();

const reassignReportsSchema = z
  .object({
    from_user_id: positiveBigIntStringSchema('from_user_id'),
    to_user_id: nullablePositiveIdSchema('to_user_id'),
  })
  .strict();

const hierarchyTreeQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .max(150, 'Search query cannot exceed 150 characters')
      .optional(),
    department_id: positiveBigIntStringSchema('department_id').optional(),
    team_id: positiveBigIntStringSchema('team_id').optional(),
    job_title: z
      .string()
      .trim()
      .max(150, 'Job title filter cannot exceed 150 characters')
      .optional(),
    role: z.enum(ROLE_LIST).optional(),
    status: z
      .enum([MEMBERSHIP_STATUSES.ACTIVE, MEMBERSHIP_STATUSES.SUSPENDED])
      .optional(),
    root_user_id: positiveBigIntStringSchema('root_user_id').optional(),
    limit: limitQuerySchema(200, 500),
  })
  .strict();

const directReportsQuerySchema = z
  .object({
    page: pageQuerySchema,
    limit: limitQuerySchema(20, 100),
  })
  .strict();

const descendantsQuerySchema = z
  .object({
    max_depth: z
      .string()
      .regex(/^[1-9]\d{0,2}$/, 'max_depth must be a positive integer')
      .transform(Number)
      .refine((val) => val >= 1 && val <= 100, {
        message: 'max_depth must be between 1 and 100',
      })
      .optional()
      .default(50),
    limit: limitQuerySchema(200, 500),
  })
  .strict();

export {
  assignManagerSchema,
  changeManagerSchema,
  updateJobTitleSchema,
  reassignReportsSchema,
  hierarchyTreeQuerySchema,
  directReportsQuerySchema,
  descendantsQuerySchema,
};
