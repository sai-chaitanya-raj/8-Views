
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

module.exports = {
  createClientSchema,
  updateClientSchema,
};
