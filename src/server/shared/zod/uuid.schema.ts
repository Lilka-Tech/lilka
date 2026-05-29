import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';

export const UuidSchema: z.ZodType<UUID> = z.uuid().transform((value) => value as UUID);
