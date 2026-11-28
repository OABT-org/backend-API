import { z } from 'zod';

export const epubUploadUrlSchema = z.object({
  body: z.object({
    sizeBytes: z.number().int().positive('sizeBytes must be a positive integer'),
    fileName: z.string().trim().max(255).optional()
  })
});

export const epubConfirmSchema = z.object({
  body: z.object({
    key: z.string().min(1, 'key is required').max(500)
  })
});

export type EpubUploadUrlInput = z.infer<typeof epubUploadUrlSchema>['body'];
export type EpubConfirmInput = z.infer<typeof epubConfirmSchema>['body'];
