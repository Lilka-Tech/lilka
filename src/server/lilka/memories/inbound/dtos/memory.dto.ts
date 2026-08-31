import { z } from 'zod';
import { UserMemorySnapshotSchema } from '@/server/api/users/inbound/dtos/user.dto';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { MemoryEntryEntity } from '../../domain/entities/memory-entry.entity';
import type { MemoryProfileEntity } from '../../domain/entities/memory-profile.entity';
import type { MemoryScopeSettingEntity } from '../../domain/entities/memory-scope-setting.entity';

const JsonRecordSchema = z.record(z.string(), z.unknown());

// Empty-string scopeId means "global/no target"; normalize it to null so the
// uuid check does not reject callers (e.g. UI passing an unresolved projectId).
const OptionalScopeIdSchema = z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.uuid().nullable().optional());

export const MemoryScopeSchema = z.object({
  scopeType: z.enum(MemoryScopeType),
  // USER identity is optional on the wire because the backend replaces it
  // with the account bound to the authenticated desktop session.
  scopeId: OptionalScopeIdSchema,
});

export const QueryMemoryScopeSettingsSchema = MemoryScopeSchema.partial().optional();
export const QueryMemoryProfilesSchema = MemoryScopeSchema.partial().optional();

export const UpdateMemoryScopeSettingSchema = MemoryScopeSchema.extend({
  memoryStrategyId: z.uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  config: JsonRecordSchema.nullable().optional(),
});

export const UpsertMemoryProfileSchema = MemoryScopeSchema.extend({
  content: z.string().max(100_000),
  active: z.boolean().optional(),
  source: z.string().nullable().optional(),
  updatedBy: z.string().nullable().optional(),
});

export const QueryMemoriesSchema = MemoryScopeSchema.extend({
  active: z.boolean().optional(),
  query: z.string().optional(),
}).partial({ scopeType: true, scopeId: true });

export const CreateMemorySchema = MemoryScopeSchema.extend({
  memoryStrategyId: z.uuid().nullable().optional(),
  title: z.string().min(1).max(200),
  content: z.string().min(1).max(50_000),
  tags: z.array(z.string().min(1)).nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
  active: z.boolean().optional(),
  source: z.string().nullable().optional(),
});

export const UpdateMemorySchema = z.object({
  id: z.uuid(),
  memoryStrategyId: z.uuid().nullable().optional(),
  title: z.string().min(1).max(200).optional(),
  content: z.string().min(1).max(50_000).optional(),
  tags: z.array(z.string().min(1)).nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
  active: z.boolean().optional(),
  source: z.string().nullable().optional(),
});

export const BuildMemoryContextSchema = z.object({
  projectId: z.uuid().nullable().optional(),
  conversationId: z.uuid().nullable().optional(),
  query: z.string().optional(),
});

export const RetryProjectMemoryExtractionSchema = z.object({ projectId: z.uuid() });
export const RetryProjectMemoryExtractionResponseSchema = z.object({ scheduledCount: z.number().int().nonnegative() });
export const UserMemorySyncResponseSchema = z.object({ snapshot: UserMemorySnapshotSchema });
export const ImportUserMemorySchema = z.object({ snapshot: UserMemorySnapshotSchema });
export type ImportUserMemoryInput = z.infer<typeof ImportUserMemorySchema>;

export const MemoryResponseSchema = z.object({
  id: z.uuid(),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  memoryStrategyId: z.string().nullable(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()).nullable().optional(),
  metadata: JsonRecordSchema.nullable().optional(),
  active: z.boolean(),
  source: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const MemoryListResponseSchema = z.array(MemoryResponseSchema);

export const MemoryProfileResponseSchema = z.object({
  id: z.uuid(),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  content: z.string(),
  active: z.boolean(),
  version: z.number(),
  source: z.string().nullable().optional(),
  updatedBy: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export const MemoryProfileListResponseSchema = z.array(MemoryProfileResponseSchema);

export const MemoryScopeSettingResponseSchema = z.object({
  id: z.uuid(),
  scopeType: z.enum(MemoryScopeType),
  scopeId: z.string().nullable(),
  memoryStrategyId: z.string().nullable(),
  enabled: z.boolean(),
  maxContextEntries: z.number(),
  config: JsonRecordSchema.nullable().optional(),
  lastConsolidationAt: z.coerce.date().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const MemoryScopeSettingListResponseSchema = z.array(MemoryScopeSettingResponseSchema);
export const BuildMemoryContextResponseSchema = z.object({ context: z.string() });

export type QueryMemoryScopeSettingsInput = z.infer<typeof QueryMemoryScopeSettingsSchema>;
export type QueryMemoryProfilesInput = z.infer<typeof QueryMemoryProfilesSchema>;
export type UpdateMemoryScopeSettingInput = z.infer<typeof UpdateMemoryScopeSettingSchema>;
export type QueryMemoriesInput = z.infer<typeof QueryMemoriesSchema>;
export type CreateMemoryInput = z.infer<typeof CreateMemorySchema>;
export type UpdateMemoryInput = z.infer<typeof UpdateMemorySchema>;
export type UpsertMemoryProfileInput = z.infer<typeof UpsertMemoryProfileSchema>;
export type BuildMemoryContextInput = z.infer<typeof BuildMemoryContextSchema>;
export type RetryProjectMemoryExtractionInput = z.infer<typeof RetryProjectMemoryExtractionSchema>;
export type MemoryResponse = z.infer<typeof MemoryResponseSchema>;
export type MemoryProfileResponse = z.infer<typeof MemoryProfileResponseSchema>;
export type MemoryScopeSettingResponse = z.infer<typeof MemoryScopeSettingResponseSchema>;

export function toMemoryResponse(entity: MemoryEntryEntity): MemoryResponse {
  return {
    id: entity.id,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    memoryStrategyId: null,
    title: entity.title,
    content: entity.content,
    tags: entity.tags ?? null,
    metadata: entity.metadata ?? null,
    active: entity.active,
    source: entity.source ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toMemoryListResponse(entities: MemoryEntryEntity[]): MemoryResponse[] {
  return entities.map((entity) => toMemoryResponse(entity));
}

export function toMemoryProfileResponse(entity: MemoryProfileEntity): MemoryProfileResponse {
  return {
    id: entity.id,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    content: entity.content,
    active: entity.active,
    version: entity.version,
    source: entity.source ?? null,
    updatedBy: entity.updatedBy ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toMemoryProfileListResponse(entities: MemoryProfileEntity[]): MemoryProfileResponse[] {
  return entities.map((entity) => toMemoryProfileResponse(entity));
}

export function toMemoryScopeSettingResponse(entity: MemoryScopeSettingEntity): MemoryScopeSettingResponse {
  return {
    id: entity.id,
    scopeType: entity.scopeType,
    scopeId: entity.scopeId ?? null,
    memoryStrategyId: entity.memoryStrategyId ?? null,
    enabled: entity.enabled,
    maxContextEntries: entity.maxContextEntries,
    config: entity.config ?? null,
    lastConsolidationAt: entity.lastConsolidationAt ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toMemoryScopeSettingListResponse(entities: MemoryScopeSettingEntity[]): MemoryScopeSettingResponse[] {
  return entities.map((entity) => toMemoryScopeSettingResponse(entity));
}
