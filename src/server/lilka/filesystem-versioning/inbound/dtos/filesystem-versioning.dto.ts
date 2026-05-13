import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { FilesystemVersioningEntity } from '../../domain/entities/filesystem-versioning.entity';

export const FilesystemVersioningSchemas = createEntitySchemas(FilesystemVersioningEntity);
export const FilesystemSnapshotSchemas = createEntitySchemas(FilesystemSnapshotEntity);

export const CreateVersioningSchema = z.object({
  operation: z.string(),
  status: z.string().default('captured'),
  conversationId: UuidSchema.optional(),
  messageId: UuidSchema.optional(),
  agentRunId: UuidSchema.optional(),
  reason: z.string().optional(),
  filesystem: FilesystemSnapshotSchemas.full.partial().optional(),
  snapshots: z.array(FilesystemSnapshotSchemas.full.partial()).optional(),
});

export const ListVersionsSchema = z
  .object({
    conversationId: UuidSchema.optional(),
    messageId: UuidSchema.optional(),
    agentRunId: UuidSchema.optional(),
    status: z.string().optional(),
  })
  .optional();

export const GetVersionSchema = z.object({ id: UuidSchema });

export const VersioningResponseSchema = FilesystemVersioningSchemas.full;
export const VersioningListResponseSchema = z.array(VersioningResponseSchema);

export type CreateVersioningInput = z.infer<typeof CreateVersioningSchema>;
export type ListVersionsInput = z.infer<typeof ListVersionsSchema>;
export type GetVersionInput = z.infer<typeof GetVersionSchema>;
