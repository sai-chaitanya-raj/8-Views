import { z } from 'zod';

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

const optionalAssigneeSchema = z
  .union([
    z.string().trim().regex(/^[1-9]\d*$/, 'assigned_to must be a positive integer'),
    z.number().int().positive(),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === undefined ? undefined : val === null ? null : String(val)));

const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Task title is required')
    .max(200, 'Task title cannot exceed 200 characters'),

  description: z
    .string()
    .trim()
    .max(5000, 'Description cannot exceed 5000 characters')
    .optional()
    .or(z.literal('')),

  due_date: optionalDueDateSchema,

  assigned_to: optionalAssigneeSchema,

  status: z.enum(['todo', 'in_progress', 'done']).default('todo'),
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

    status: z.enum(['todo', 'in_progress', 'done']).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const updateTaskStatusSchema = z.object({
  status: z.enum(['todo', 'in_progress', 'done'], {
    message: 'Status must be one of: todo, in_progress, done',
  }),
});

const addDependencySchema = z.object({
  depends_on_task_id: z
    .union([
      z.string().trim().regex(/^[1-9]\d*$/, 'depends_on_task_id must be a positive integer'),
      z.number().int().positive(),
    ])
    .transform((val) => String(val)),
});

export {
  createTaskSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
  addDependencySchema,
  isValidIsoDate,
};
