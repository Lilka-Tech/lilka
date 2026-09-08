import { z } from 'zod';

export const CapturedHistorySchema = z
  .object({
    deviceId: z.string().uuid(),
    policyVersion: z.number().int().positive(),
    sequence: z.number().int().nonnegative(),
    sessionId: z.string().uuid(),
    observedAt: z.string().datetime({ offset: true }),
    localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    appId: z.string().max(512),
    title: z.string().max(2048),
    url: z.string().url().max(4096).optional(),
    canonicalPath: z
      .string()
      .min(1)
      .max(8192)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
      .regex(/^[^\u0000-\u001f\u007f]+$/)
      .optional(),
    text: z.string().max(100_000),
    accessibilityAvailable: z.boolean(),
    // Omitted on legacy evidence; false does not imply complete native AX coverage.
    accessibilityTextLimitReached: z.boolean().optional(),
    screenshot: z
      .object({
        mimeType: z.literal('image/png'),
        data: z
          .string()
          .max(8 * 1024 * 1024)
          .regex(/^[A-Za-z0-9+/]*={0,2}$/),
      })
      .optional(),
  })
  .strict();
export type CapturedHistory = z.infer<typeof CapturedHistorySchema>;
