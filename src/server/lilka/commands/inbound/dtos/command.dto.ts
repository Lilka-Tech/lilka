import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { CommandEntity } from '../../domain/entities/command.entity';

export const CommandSchemas = createEntitySchemas(CommandEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CreateCommandSchema = CommandSchemas.create;

export const UpdateCommandSchema = z
  .object({
    id: UuidSchema,
    projectId: UuidSchema,
  })
  .and(
    CommandSchemas.patch.omit({
      id: true,
      projectId: true,
    }),
  );

export const QueryCommandByIdSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});

export const DeleteCommandSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});

export const QueryCommandsSchema = z.object({ projectId: UuidSchema });

export const CopyCommandToProjectSchema = z.object({
  commandId: UuidSchema,
  sourceProjectId: UuidSchema,
  targetProjectId: UuidSchema,
});

export const CommandResponseSchema = CommandSchemas.full;
export const CommandListResponseSchema = z.array(CommandResponseSchema);

export type CreateCommandInput = z.infer<typeof CreateCommandSchema>;
export type UpdateCommandInput = z.infer<typeof UpdateCommandSchema> &
  DeepPartial<CommandEntity> & {
    id: UUID;
  };
export type QueryCommandByIdInput = z.infer<typeof QueryCommandByIdSchema>;
export type QueryCommandsInput = z.infer<typeof QueryCommandsSchema>;
export type DeleteCommandInput = z.infer<typeof DeleteCommandSchema>;
export type CopyCommandToProjectInput = z.infer<typeof CopyCommandToProjectSchema>;
export type CommandResponse = z.infer<typeof CommandResponseSchema>;
export type CommandListResponse = z.infer<typeof CommandListResponseSchema>;
