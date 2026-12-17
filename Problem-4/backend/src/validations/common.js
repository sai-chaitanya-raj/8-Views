import { z } from 'zod';
import { isPositiveBigIntString } from '../utils/parseId.js';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255, 'Email cannot exceed 255 characters')
  .pipe(z.email('Please provide a valid email address'));

const optionalEmailSchema = z
  .union([
    z
      .string()
      .trim()
      .toLowerCase()
      .max(255, 'Email cannot exceed 255 characters')
      .pipe(
        z.union([
          z.email('Please provide a valid email address'),
          z.literal(''),
        ])
      ),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === null ? '' : val));

const strongPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(100, 'Password cannot exceed 100 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/\d/, 'Password must contain at least one number');

const positiveBigIntStringSchema = (label = 'ID') =>
  z
    .string()
    .trim()
    .refine((val) => isPositiveBigIntString(val), {
      message: `${label} must be a positive integer`,
    });

const isValidPhoneNumber = (value) => {
  if (value === '') return true;
  if (value.length > 20) return false;
  if (!/^\+?[\d\s\-()]+$/.test(value)) return false;
  if (value.indexOf('+') > 0) return false;

  const digitsOnly = value.replace(/\D/g, '');
  if (value.startsWith('+')) {
    return digitsOnly.length >= 10 && digitsOnly.length <= 15;
  }
  return digitsOnly.length === 10;
};

const optionalPhoneSchema = z
  .union([
    z
      .string()
      .trim()
      .max(20, 'Phone number cannot exceed 20 characters')
      .refine(isValidPhoneNumber, {
        message:
          'Phone number must be 10 digits, or a valid international number starting with + (10–15 digits)',
      }),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === null ? '' : val));

export {
  emailSchema,
  optionalEmailSchema,
  strongPasswordSchema,
  positiveBigIntStringSchema,
  isValidPhoneNumber,
  optionalPhoneSchema,
};
