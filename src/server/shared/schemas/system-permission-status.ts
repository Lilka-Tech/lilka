import { z } from 'zod';
export const SystemPermissionStateSchema = z.enum(['granted', 'denied', 'not-determined', 'restricted', 'unsupported', 'unknown']);
export const SystemPermissionSnapshotSchema = z.object({
  observedAt: z.string(),
  source: z.enum(['electron', 'unavailable']),
  reason: z.enum(['bridge-unavailable']).optional(),
  capabilities: z.object({ accessibility: SystemPermissionStateSchema, 'screen-recording': SystemPermissionStateSchema }),
});
export type SystemPermissionSnapshot = z.infer<typeof SystemPermissionSnapshotSchema>;
