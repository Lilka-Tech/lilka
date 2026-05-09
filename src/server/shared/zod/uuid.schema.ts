import type { UUID } from 'node:crypto';
import { z } from 'zod';

export const UuidSchema: z.ZodType<UUID> = z.uuid().transform((value) => value as UUID);
