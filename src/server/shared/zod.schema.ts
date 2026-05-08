import { z } from 'zod';
import { UuidSchema } from './zod/uuid.schema';

export const NullableUuidSchema = UuidSchema.nullable().optional();
export const NullableStringSchema = z.string().nullable().optional();
export const NullableNumberSchema = z.number().nullable().optional();