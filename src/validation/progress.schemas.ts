import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Must be a valid ID');

export const locatorSchema = z.object({
  cfi: z.string().max(2000).optional(),
  href: z.string().max(1000).optional(),
  progression: z.number().min(0).max(1).optional(),
  totalProgression: z.number().min(0).max(1).optional()
}).refine((l) => l.cfi || l.href, { message: 'locator needs at least cfi or href' });

export const upsertProgressSchema = z.object({
  params: z.object({ bookId: objectId }),
  body: z
    .object({
      chapterId: objectId.optional(),
      position: z.number().min(0).optional(),
      locator: locatorSchema.optional(),
      percentComplete: z.number().min(0).max(100).optional(),
      isCompleted: z.boolean().optional(),
      deviceId: z.string().trim().max(200).optional(),
      /** When the device recorded this position (ISO-8601). Defaults to now. */
      clientUpdatedAt: z
        .string()
        .datetime({ message: 'clientUpdatedAt must be an ISO-8601 datetime' })
        .optional(),
      /**
       * Set true when the reader deliberately jumped backwards (e.g. re-reading),
       * so a lower percentComplete is accepted.
       */
      rewind: z.boolean().optional()
    })
    .refine((b) => b.chapterId || b.locator, {
      message: 'Provide chapterId (in-app reader) or locator (EPUB reader)',
      path: ['chapterId']
    })
});

export type UpsertProgressInput = z.infer<typeof upsertProgressSchema>['body'];
