import { z } from 'zod';
import { SystemBehaviorKeySchema } from '@/server/lilka/system-behaviors/domain/system-behavior';

const SystemBehaviorPackageEntrySchema = z
  .object({
    enabled: z.boolean(),
    prompts: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const SystemBehaviorPackageSchema = z
  .object(
    Object.fromEntries(
      SystemBehaviorKeySchema.options.map((key) => [key, SystemBehaviorPackageEntrySchema.optional()]),
    ) as unknown as Record<(typeof SystemBehaviorKeySchema.options)[number], typeof SystemBehaviorPackageEntrySchema>,
  )
  .partial()
  .strict();

export type SystemBehaviorPackage = z.infer<typeof SystemBehaviorPackageSchema>;
