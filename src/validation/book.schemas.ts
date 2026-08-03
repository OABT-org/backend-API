import { z } from 'zod';

export const createBookSchema = z.object({
  body: z.object({
    title: z.string().min(1, 'Title is required').max(200, 'Title too long').trim(),
    description: z.string().min(10, 'Description too short').max(5000, 'Description too long').trim(),
    coverImage: z.string().url('Cover image must be a valid URL'),
    genres: z
      .array(z.string().trim().max(50))
      .min(1, 'At least one genre is required')
      .max(5, 'Maximum 5 genres'),
    accessTier: z.enum(['free', 'premium']).optional().default('free'),
    visibility: z.enum(['public', 'private']).optional().default('public'),
    tags: z.array(z.string().trim().max(50)).max(10).optional().default([])
  })
});

export const updateBookSchema = z.object({
  body: z
    .object({
      title: z.string().min(1).max(200).trim().optional(),
      description: z.string().min(10).max(5000).trim().optional(),
      coverImage: z.string().url().optional(),
      genres: z.array(z.string().trim().max(50)).min(1).max(5).optional(),
      accessTier: z.enum(['free', 'premium']).optional(),
      visibility: z.enum(['public', 'private']).optional(),
      tags: z.array(z.string().trim().max(50)).max(10).optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

export const bookQuerySchema = z.object({
  query: z.object({
    q: z.string().trim().max(200).optional(),
    genre: z.string().trim().max(50).optional(),
    accessTier: z.enum(['free', 'premium']).optional(),
    sort: z.enum(['newest', 'oldest', 'rating', 'popular']).optional().default('newest'),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(20)
  })
});

export type CreateBookInput = z.infer<typeof createBookSchema>['body'];
export type UpdateBookInput = z.infer<typeof updateBookSchema>['body'];
export type BookQueryInput = z.infer<typeof bookQuerySchema>['query'];
