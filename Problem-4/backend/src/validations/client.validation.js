
const { z } = require('zod');

const createClientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Client name is required')
    .max(150, 'Client name cannot exceed 150 characters'),

  
email: z
  .string()
  .trim()
  .max(255, 'Email cannot exceed 255 characters')
  .pipe(
    z.union([
      z.email('Please provide a valid email address'),
      z.literal(''),
    ])
  )
  .optional(),

  
  phone: z
    .string()
    .trim()
    .max(20, 'Phone number cannot exceed 20 characters')
    .optional()
    .or(z.literal('')),

  status: z
    .enum(['active', 'paused'])
    .default('active'),
});

const updateClientSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Client name is required')
      .max(150, 'Client name cannot exceed 150 characters')
      .optional(),

    email: z
      .string()
      .trim()
      .max(255, 'Email cannot exceed 255 characters')
      .pipe(
        z.union([
          z.email('Please provide a valid email address'),
          z.literal(''),
        ])
      )
      .optional(),

    phone: z
      .string()
      .trim()
      .max(20, 'Phone number cannot exceed 20 characters')
      .optional()
      .or(z.literal('')),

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

  page: z
    .string()
    .regex(/^[1-9]\d*$/, 'page must be a positive integer')
    .transform(Number)
    .optional()
    .default(1),

  limit: z
    .string()
    .regex(/^[1-9]\d*$/, 'limit must be a positive integer')
    .transform(Number)
    .refine((val) => val >= 1 && val <= 100, {
      message: 'limit must be between 1 and 100',
    })
    .optional()
    .default(20),
});

module.exports = {
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
};
