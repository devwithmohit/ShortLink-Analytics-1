import { Request, Response, NextFunction } from 'express';
import { z, ZodError } from 'zod';

// ==================== AUTH SCHEMAS ====================

export const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60, 'Name cannot exceed 60 characters'),
  email: z.string().trim().toLowerCase().email('Invalid email address format'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(100, 'Password cannot exceed 100 characters')
});

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address format'),
  password: z.string().min(1, 'Password is required')
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required')
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long')
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address format')
});

export const ResetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address format'),
  code: z.string().trim().length(6, 'Verification code must be exactly 6 digits'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long')
});

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60).optional(),
  email: z.string().trim().toLowerCase().email('Invalid email address format').optional()
});

// ==================== URL SCHEMAS ====================

export const CreateUrlSchema = z.object({
  originalUrl: z
    .string()
    .trim()
    .url('Must be a valid HTTP or HTTPS URL')
    .refine((url) => url.startsWith('http://') || url.startsWith('https://'), {
      message: 'Protocol must be http:// or https://'
    }),
  customAlias: z
    .string()
    .trim()
    .min(3, 'Custom alias must be at least 3 characters')
    .max(32, 'Custom alias cannot exceed 32 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Custom alias can only contain letters, numbers, underscores, and hyphens')
    .optional(),
  expiresAt: z
    .string()
    .refine((val) => !val || !isNaN(Date.parse(val)), {
      message: 'expiresAt must be a valid ISO 8601 date string'
    })
    .optional(),
  password: z
    .string()
    .min(4, 'Access password must be at least 4 characters long')
    .max(50, 'Access password cannot exceed 50 characters')
    .optional()
});

export const UpdateUrlSchema = z.object({
  originalUrl: z.string().trim().url().optional(),
  customAlias: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  expiresAt: z.string().optional().nullable(),
  isEnabled: z.boolean().optional(),
  password: z.string().min(4).optional().nullable()
});

export const UnlockUrlSchema = z.object({
  shortCode: z.string().trim().min(1, 'Short code is required'),
  password: z.string().min(1, 'Password is required')
});

// ==================== API KEY SCHEMAS ====================

export const CreateApiKeySchema = z.object({
  name: z.string().trim().min(2, 'Key name must be at least 2 characters').max(50, 'Key name cannot exceed 50 characters')
});

// ==================== ADMIN SCHEMAS ====================

export const BlockUserSchema = z.object({
  isBlocked: z.boolean()
});

// ==================== VALIDATION MIDDLEWARE ====================

export function validateBody(schema: z.ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      req.body = await schema.parseAsync(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const issues = err.issues || (err as any).errors || [];
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Validation failed on request payload',
          details: issues.map((e: any) => ({
            field: Array.isArray(e.path) ? e.path.join('.') : String(e.path || ''),
            message: e.message
          }))
        });
      }
      next(err);
    }
  };
}

export function validateQuery(schema: z.ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      req.query = (await schema.parseAsync(req.query)) as any;
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const issues = err.issues || (err as any).errors || [];
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Validation failed on query parameters',
          details: issues.map((e: any) => ({
            field: Array.isArray(e.path) ? e.path.join('.') : String(e.path || ''),
            message: e.message
          }))
        });
      }
      next(err);
    }
  };
}
