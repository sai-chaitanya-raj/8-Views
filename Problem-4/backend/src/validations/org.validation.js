import { z } from 'zod';
import { positiveBigIntStringSchema } from './common.js';

const ORG_STATUSES = ['ACTIVE', 'INACTIVE'];
const TEAM_MEMBER_STATUSES = ['ACTIVE', 'INACTIVE'];
const TEAM_MEMBER_FILTER_STATUSES = ['ACTIVE', 'INACTIVE', 'REMOVED', 'all'];

const optionalDescriptionSchema = z
  .union([
    z.string().trim().max(5000, 'Description cannot exceed 5000 characters'),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === '' || val === null ? null : val));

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

const createDepartmentSchema = z.object({
  name: z
    .string({ error: 'Department name is required' })
    .trim()
    .min(1, 'Department name is required')
    .max(150, 'Department name cannot exceed 150 characters'),

  description: optionalDescriptionSchema,

  status: z
    .enum(ORG_STATUSES, {
      message: 'Status must be ACTIVE or INACTIVE',
    })
    .default('ACTIVE'),
}).strict();

const updateDepartmentSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Department name is required')
      .max(150, 'Department name cannot exceed 150 characters')
      .optional(),

    description: optionalDescriptionSchema,
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const listDepartmentsQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .max(150, 'Search query cannot exceed 150 characters')
      .optional(),

    status: z
      .enum(ORG_STATUSES, {
        message: 'Status filter must be ACTIVE or INACTIVE',
      })
      .optional(),

    page: pageQuerySchema,

    limit: limitQuerySchema,
  })
  .strict();

const createTeamSchema = z.object({
  department_id: positiveBigIntStringSchema('department_id'),

  name: z
    .string({ error: 'Team name is required' })
    .trim()
    .min(1, 'Team name is required')
    .max(150, 'Team name cannot exceed 150 characters'),

  description: optionalDescriptionSchema,

  status: z
    .enum(ORG_STATUSES, {
      message: 'Status must be ACTIVE or INACTIVE',
    })
    .default('ACTIVE'),
}).strict();

const updateTeamSchema = z
  .object({
    department_id: positiveBigIntStringSchema('department_id').optional(),

    name: z
      .string()
      .trim()
      .min(1, 'Team name is required')
      .max(150, 'Team name cannot exceed 150 characters')
      .optional(),

    description: optionalDescriptionSchema,
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const listTeamsQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .max(150, 'Search query cannot exceed 150 characters')
      .optional(),

    department_id: positiveBigIntStringSchema('department_id').optional(),

    status: z
      .enum(ORG_STATUSES, {
        message: 'Status filter must be ACTIVE or INACTIVE',
      })
      .optional(),

    page: pageQuerySchema,

    limit: limitQuerySchema,
  })
  .strict();

const addTeamMemberSchema = z
  .object({
    user_id: positiveBigIntStringSchema('user_id'),

    status: z
      .enum(TEAM_MEMBER_STATUSES, {
        message: 'Membership status must be ACTIVE or INACTIVE',
      })
      .default('ACTIVE'),
  })
  .strict();

const updateTeamMemberStatusSchema = z
  .object({
    status: z.enum(TEAM_MEMBER_STATUSES, {
      message: 'Membership status must be ACTIVE or INACTIVE',
    }),
  })
  .strict();

const listTeamMembersQuerySchema = z
  .object({
    status: z
      .enum(TEAM_MEMBER_FILTER_STATUSES, {
        message: 'Status filter must be one of: ACTIVE, INACTIVE, REMOVED, all',
      })
      .optional(),

    page: pageQuerySchema,

    limit: limitQuerySchema,
  })
  .strict();

const assignTeamManagerSchema = z
  .object({
    user_id: positiveBigIntStringSchema('user_id'),
  })
  .strict();

export {
  ORG_STATUSES,
  TEAM_MEMBER_STATUSES,
  createDepartmentSchema,
  updateDepartmentSchema,
  listDepartmentsQuerySchema,
  createTeamSchema,
  updateTeamSchema,
  listTeamsQuerySchema,
  addTeamMemberSchema,
  updateTeamMemberStatusSchema,
  listTeamMembersQuerySchema,
  assignTeamManagerSchema,
};
