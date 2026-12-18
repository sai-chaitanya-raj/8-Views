import { z } from 'zod';

const MAX_NOTE_LENGTH = 5000;

const noteContentSchema = z
  .string({ error: 'Note content must be a string' })
  .trim()
  .min(1, 'Note content cannot be empty')
  .max(MAX_NOTE_LENGTH, `Note content cannot exceed ${MAX_NOTE_LENGTH} characters`);

const createNoteSchema = z
  .object({
    content: noteContentSchema,
  })
  .strict();

const updateNoteSchema = z
  .object({
    content: noteContentSchema,
  })
  .strict();

const listNotesQuerySchema = z
  .object({
    sort: z
      .enum(['newest', 'oldest'], {
        message: 'sort must be one of: newest, oldest',
      })
      .optional()
      .default('newest'),

    page: z
      .string()
      .regex(/^[1-9]\d{0,5}$/, 'page must be a positive integer')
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

const listActivityQuerySchema = z
  .object({
    category: z
      .enum(['all', 'client', 'task', 'note'], {
        message: 'category must be one of: all, client, task, note',
      })
      .optional()
      .default('all'),

    page: z
      .string()
      .regex(/^[1-9]\d{0,5}$/, 'page must be a positive integer')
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
      .default(15),
  })
  .strict();

export {
  MAX_NOTE_LENGTH,
  createNoteSchema,
  updateNoteSchema,
  listNotesQuerySchema,
  listActivityQuerySchema,
};
