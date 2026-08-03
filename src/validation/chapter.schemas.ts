import { z } from 'zod';

export const createChapterSchema = z.object({
  body: z.object({
    title: z.string().min(1, 'Title is required').max(300, 'Title too long').trim(),
    chapterNumber: z.number().int().min(1, 'Chapter number must be at least 1'),
    body: z
      .string()
      .min(1, 'Chapter content is required')
      .max(500_000, 'Chapter content too long'),
    isPreview: z.boolean().optional().default(false),
    status: z.enum(['draft', 'published']).optional().default('draft')
  })
});

export const updateChapterSchema = z.object({
  body: z
    .object({
      title: z.string().min(1).max(300).trim().optional(),
      chapterNumber: z.number().int().min(1).optional(),
      body: z.string().min(1).max(500_000).optional(),
      isPreview: z.boolean().optional(),
      status: z.enum(['draft', 'published', 'archived']).optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

export type CreateChapterInput = z.infer<typeof createChapterSchema>['body'];
export type UpdateChapterInput = z.infer<typeof updateChapterSchema>['body'];
