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

const optionalDueDateSchema = z
  .union([
    z
      .string()
      .trim()
      .refine((val) => val === '' || isValidIsoDate(val), {
        message: 'Invalid due_date: expected a valid YYYY-MM-DD date',
      }),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === '' ? null : val));

const positiveIdInputSchema = (label) =>
  z
    .union([
      z
        .string()
        .trim()
        .refine((val) => isPositiveBigIntString(val), {
          message: `${label} must be a positive integer`,
        }),
      z.number().int().positive().max(MAX_PG_BIGINT_NUM),
    ])
    .transform((val) => String(val));

const optionalAssigneeSchema = z
  .union([positiveIdInputSchema('assigned_to'), z.null()])
  .optional();

const optionalTeamIdsSchema = z
  .array(positiveIdInputSchema('team_ids'))
  .max(50, 'Cannot assign more than 50 teams to a single task')
  .optional();

const optionalDescriptionSchema = z
  .union([
    z.string().trim().max(5000, 'Description cannot exceed 5000 characters'),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === null ? '' : val));

const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Task title is required')
    .max(200, 'Task title cannot exceed 200 characters'),

  description: optionalDescriptionSchema,

  due_date: optionalDueDateSchema,

  assigned_to: optionalAssigneeSchema,

  team_ids: optionalTeamIdsSchema,

  status: z.enum(TASK_STATUSES).default('todo'),

  priority: z
    .enum(TASK_PRIORITIES, {
      message: 'Priority must be one of: low, medium, high',
    })
    .default('medium'),
});

const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Task title is required')
      .max(200, 'Task title cannot exceed 200 characters')
      .optional(),

    description: z
      .union([
        z.string().trim().max(5000, 'Description cannot exceed 5000 characters'),
        z.null(),
      ])
      .optional(),

    due_date: optionalDueDateSchema,

    assigned_to: optionalAssigneeSchema,

    team_ids: optionalTeamIdsSchema,

    status: z.enum(TASK_STATUSES).optional(),

    priority: z
      .enum(TASK_PRIORITIES, {
        message: 'Priority must be one of: low, medium, high',
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const updateTaskStatusSchema = z.object({
  status: z.enum(TASK_STATUSES, {
    message: 'Status must be one of: todo, in_progress, done',
  }),
});

const kanbanBoardQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(150, 'Search query cannot exceed 150 characters')
    .optional(),

  status: z
    .enum(TASK_STATUSES, {
      message: 'Status must be one of: todo, in_progress, done',
    })
    .optional(),

  priority: z
    .enum(TASK_PRIORITIES, {
      message: 'Priority must be one of: low, medium, high',
    })
    .optional(),

  assigned_to: z
    .union([z.literal('unassigned'), positiveIdInputSchema('assigned_to')])
    .optional(),

  client_id: positiveIdInputSchema('client_id').optional(),

  team_id: positiveIdInputSchema('team_id').optional(),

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
    .refine((val) => val >= 1 && val <= 500, {
      message: 'limit must be between 1 and 500',
    })
    .optional()
    .default(200),
});

const MAX_CALENDAR_RANGE_DAYS = 400;

const requiredIsoDateSchema = (label) =>
  z
    .string({
      message: `${label} is required`,
    })
    .trim()
    .refine((val) => isValidIsoDate(val), {
      message: `Invalid ${label}: expected a valid YYYY-MM-DD date`,
    });

const calendarEventsQuerySchema = z
  .object({
    start: requiredIsoDateSchema('start'),
    end: requiredIsoDateSchema('end'),
    assigneeId: z
      .union([z.literal('unassigned'), positiveIdInputSchema('assigneeId')])
      .optional(),
    clientId: positiveIdInputSchema('clientId').optional(),
    teamId: positiveIdInputSchema('teamId').optional(),
    priority: z
      .enum(TASK_PRIORITIES, {
        message: 'Priority must be one of: low, medium, high',
      })
      .optional(),
    status: z
      .enum(TASK_STATUSES, {
        message: 'Status must be one of: todo, in_progress, done',
      })
      .optional(),
    search: z
      .string()
      .trim()
      .max(150, 'Search query cannot exceed 150 characters')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const startMs = Date.parse(`${data.start}T00:00:00.000Z`);
    const endMs = Date.parse(`${data.end}T00:00:00.000Z`);
    if (startMs >= endMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: 'end date must be strictly after start date',
      });
      return;
    }
    const rangeDays = (endMs - startMs) / (1000 * 60 * 60 * 24);
    if (rangeDays > MAX_CALENDAR_RANGE_DAYS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: `Date range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
      });
    }
  });

const calendarUnscheduledQuerySchema = z
  .object({
    assigneeId: z
      .union([z.literal('unassigned'), positiveIdInputSchema('assigneeId')])
      .optional(),
    clientId: positiveIdInputSchema('clientId').optional(),
    teamId: positiveIdInputSchema('teamId').optional(),
    priority: z
      .enum(TASK_PRIORITIES, {
        message: 'Priority must be one of: low, medium, high',
      })
      .optional(),
    status: z
      .enum(TASK_STATUSES, {
        message: 'Status must be one of: todo, in_progress, done',
      })
      .optional(),
    search: z
      .string()
      .trim()
      .max(150, 'Search query cannot exceed 150 characters')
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
      .default(10),
  })
  .strict();

const addDependencySchema = z.object({
  depends_on_task_id: positiveIdInputSchema('depends_on_task_id'),
});

const assignIndividualTaskSchema = z
  .object({
    assigned_to: z.union([positiveIdInputSchema('assigned_to'), z.null()]),
  })
  .strict();

const assignTaskTeamSchema = z
  .object({
    team_id: positiveIdInputSchema('team_id'),
  })
  .strict();

const listTasksQuerySchema = z
  .object({
    search: z.string().trim().max(150).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    assigned_to: z
      .union([z.literal('unassigned'), positiveIdInputSchema('assigned_to')])
      .optional(),
    client_id: positiveIdInputSchema('client_id').optional(),
    team_id: positiveIdInputSchema('team_id').optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,6}$/, 'page must be a positive integer')
      .transform(Number)
      .refine((val) => val >= 1 && val <= 100000)
      .optional()
      .default(1),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/, 'limit must be a positive integer')
      .transform(Number)
      .refine((val) => val >= 1 && val <= 100)
      .optional()
      .default(20),
  })
  .strict();

const clientTasksQuerySchema = z
  .object({
    assigned_to: z
      .union([z.literal('unassigned'), positiveIdInputSchema('assigned_to')])
      .optional(),
    team_id: positiveIdInputSchema('team_id').optional(),
  })
  .strict();

const workloadQuerySchema = z
  .object({
    team_id: positiveIdInputSchema('team_id').optional(),
    user_id: positiveIdInputSchema('user_id').optional(),
  })
  .strict();

export {
  TASK_STATUSES,
  TASK_PRIORITIES,
  MAX_CALENDAR_RANGE_DAYS,
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  kanbanBoardQuerySchema,
  calendarEventsQuerySchema,
  calendarUnscheduledQuerySchema,
  addDependencySchema,
  assignIndividualTaskSchema,
  assignTaskTeamSchema,
  listTasksQuerySchema,
  clientTasksQuerySchema,
  workloadQuerySchema,
  isValidIsoDate,
};
