import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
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
  })
  .and(
    CommandSchemas.patch.omit({
      id: true,
    }),
  );

export const QueryCommandByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryCommandsByAgentSchema = z.object({
  agentId: UuidSchema,
});

export const DeleteCommandSchema = z.object({
  id: UuidSchema,
});

export const CommandResponseSchema = CommandSchemas.full;
export const CommandListResponseSchema = z.array(CommandResponseSchema);

export type CreateCommandInput = z.infer<typeof CreateCommandSchema>;
export type UpdateCommandInput = z.infer<typeof UpdateCommandSchema> &
  DeepPartial<CommandEntity> & {
    id: UUID;
  };
export type QueryCommandByIdInput = z.infer<typeof QueryCommandByIdSchema>;
export type QueryCommandsByAgentInput = z.infer<typeof QueryCommandsByAgentSchema>;
export type DeleteCommandInput = z.infer<typeof DeleteCommandSchema>;
export type CommandResponse = z.infer<typeof CommandResponseSchema>;
export type CommandListResponse = z.infer<typeof CommandListResponseSchema>;
