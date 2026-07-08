import { z } from 'zod';

export const AppleIntelligenceStatusResponseSchema = z.object({
  platformSupported: z.boolean(),
  available: z.boolean(),
  baseUrl: z.string().nullable(),
});

export type AppleIntelligenceStatusResponse = z.infer<typeof AppleIntelligenceStatusResponseSchema>;
