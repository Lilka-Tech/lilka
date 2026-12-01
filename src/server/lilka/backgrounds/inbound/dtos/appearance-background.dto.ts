import { z } from 'zod';
import { AppearanceBackgroundDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { AppearanceBackgroundEntity } from '../../domain/entities/appearance-background.entity';

const schemas = createEntitySchemas(AppearanceBackgroundEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const AppearanceBackgroundResponseSchema = schemas.full;
export const AppearanceBackgroundListResponseSchema = z.array(AppearanceBackgroundResponseSchema);
export const AppearanceBackgroundIdInputSchema = z.object({ id: UuidSchema });
export const SaveAppearanceBackgroundInputSchema = z.object({
  id: UuidSchema.nullable().optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  definition: AppearanceBackgroundDefinitionSchema,
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});
export const DeleteAppearanceBackgroundResponseSchema = z.object({ success: z.boolean() });

export type SaveAppearanceBackgroundInput = z.infer<typeof SaveAppearanceBackgroundInputSchema>;
export type AppearanceBackgroundIdInput = z.infer<typeof AppearanceBackgroundIdInputSchema>;
