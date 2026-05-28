import { z } from 'zod';
import { UuidSchema } from './uuid.schema';

export const NullableUuidSchema = UuidSchema.nullable().optional();
export const NullableStringSchema = z.string().nullable().optional();
export const NullableNumberSchema = z.number().nullable().optional();
export const JsonObjectSchema = z.record(z.string(), z.unknown());
export const NullableJsonObjectSchema = JsonObjectSchema.nullable().optional();
