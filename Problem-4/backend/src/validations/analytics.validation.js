import { z } from 'zod';
import { isPositiveBigIntString } from '../utils/parseId.js';

const MAX_PG_BIGINT_NUM = 9007199254740991;
const TASK_STATUSES = ['todo', 'in_progress', 'done'];
const TASK_PRIORITIES = ['low', 'medium', 'high'];

const isValidIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const optionalDateQuerySchema = z
  .string()
  .trim()
  .refine((val) => val === '' || isValidIsoDate(val), {
    message: 'Invalid date format: expected YYYY-MM-DD',
  })
  .optional()
  .transform((val) => (val === '' ? undefined : val));

const optionalPositiveIdQuerySchema = (label) =>
  z
    .union([
      z
        .string()
        .trim()
        .refine((val) => val === '' || isPositiveBigIntString(val), {
          message: `${label} must be a positive integer`,
        }),
      z.number().int().positive().max(MAX_PG_BIGINT_NUM),
    ])
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return undefined;
      return String(val);
    });

const optionalAssignedToFilterSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      val === '' || val === 'unassigned' || isPositiveBigIntString(val),
    {
      message: 'assigned_to must be a positive integer or unassigned',
    }
  )
  .optional()
  .transform((val) => (val === '' ? undefined : val));

const optionalBooleanQuerySchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((val) => val === 'true');

const baseAnalyticsObjectSchema = z.object({
  start_date: optionalDateQuerySchema,
  end_date: optionalDateQuerySchema,
  due_soon_days: z.coerce.number().int().min(1).max(90).default(7),
  department_id: optionalPositiveIdQuerySchema('department_id'),
  team_id: optionalPositiveIdQuerySchema('team_id'),
  client_id: optionalPositiveIdQuerySchema('client_id'),
  user_id: optionalPositiveIdQuerySchema('user_id'),
  assigned_to: optionalAssignedToFilterSchema,
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  include_inactive: optionalBooleanQuerySchema,
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const analyticsQuerySchema = baseAnalyticsObjectSchema.refine(
  (data) => {
    if (data.start_date && data.end_date) {
      return data.start_date <= data.end_date;
    }
    return true;
  },
  {
    message: 'start_date cannot be after end_date',
    path: ['start_date'],
  }
);

export { analyticsQuerySchema, isValidIsoDate };
