import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { AgencyBaseSchema } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { FilesystemWatcherEntity } from '../../../../domain/filesystem-watcher/entities/filesystem-watcher.entity';

export const FilesystemWatcherSchemas = createEntitySchemas(FilesystemWatcherEntity, {
  omitFromCreate: ['id', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'createdAt', 'updatedAt'],
});

export const CreateWatcherSchema = FilesystemWatcherSchemas.create.omit({ agency: true }).extend({
  agencyId: UuidSchema,
});

export const UpdateWatcherSchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    FilesystemWatcherSchemas.patch.omit({
      id: true,
      agency: true,
    }),
  );

export const QueryWatcherByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteWatcherSchema = z.object({
  id: UuidSchema,
});

export const FilesystemWatcherResponseSchema = FilesystemWatcherSchemas.full.extend({
  agency: z.lazy(() => AgencyBaseSchema).optional(),
});

export const FilesystemWatcherListResponseSchema = z.array(FilesystemWatcherResponseSchema);

export const SubscribeWorkspaceChangesSchema = z.object({
  path: z.string().min(1),
});

export const SubscribeFolderChangesSchema = z.object({
  path: z.string().min(1),
  recursive: z.boolean().optional(),
  projectRoot: z.string().optional(),
});

// Array of absolute paths changed since the previous emission. An empty array means the
// specific paths are unknown (platform limitation) and consumers should refresh everything.
export const SyncWatchNotificationSchema = z.array(z.string());

export const WorkspaceChangeEventResponseSchema = SyncWatchNotificationSchema;
export const FolderChangeEventResponseSchema = z.object({
  changedPaths: SyncWatchNotificationSchema,
});

export type CreateWatcherInput = z.infer<typeof CreateWatcherSchema> & {
  agencyId: UUID;
};
export type UpdateWatcherInput = z.infer<typeof UpdateWatcherSchema> &
  DeepPartial<FilesystemWatcherEntity> & {
    id: UUID;
  };
export type QueryWatcherByIdInput = z.infer<typeof QueryWatcherByIdSchema>;
export type DeleteWatcherInput = z.infer<typeof DeleteWatcherSchema>;
export type SubscribeWorkspaceChangesInput = z.infer<typeof SubscribeWorkspaceChangesSchema>;
export type SubscribeFolderChangesInput = z.infer<typeof SubscribeFolderChangesSchema>;
export type FilesystemWatcherResponse = z.infer<typeof FilesystemWatcherResponseSchema>;
export type FilesystemWatcherListResponse = z.infer<typeof FilesystemWatcherListResponseSchema>;
