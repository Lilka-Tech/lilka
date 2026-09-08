import { z } from 'zod';

/** No free-form diagnostics: native errors can contain private window content. */
export const HistoryCaptureStatusSchema = z
  .object({
    id: z.string().uuid(),
    deviceId: z.string().uuid(),
    sessionId: z.string().uuid(),
    policyVersion: z.number().int().positive(),
    observedAt: z.string().datetime(),
    state: z.enum(['capturing', 'paused', 'permission-required', 'unavailable', 'error']),
  })
  .strict();
export type HistoryCaptureStatus = z.infer<typeof HistoryCaptureStatusSchema>;
