import { z } from 'zod';

export const createReviewSchema = z.object({
  body: z.object({
    rating: z
      .number()
      .int('Rating must be a whole number')
      .min(1, 'Minimum rating is 1')
      .max(5, 'Maximum rating is 5'),
    title: z.string().trim().max(200, 'Title too long').optional(),
    body: z
      .string()
      .min(10, 'Review must be at least 10 characters')
      .max(3000, 'Review too long')
      .trim()
  })
});

export const updateReviewSchema = z.object({
  body: z
    .object({
      rating: z.number().int().min(1).max(5).optional(),
      title: z.string().trim().max(200).optional(),
      body: z.string().min(10).max(3000).trim().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>['body'];
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>['body'];
