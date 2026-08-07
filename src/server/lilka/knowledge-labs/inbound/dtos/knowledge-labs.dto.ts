import { z } from 'zod';
import { KnowledgeArtifactType } from '@/server/shared/enums/knowledge-labs/knowledge-artifact-type.enum';
import { KnowledgeChunkType } from '@/server/shared/enums/knowledge-labs/knowledge-chunk-type.enum';
import { KnowledgeSourceStatus } from '@/server/shared/enums/knowledge-labs/knowledge-source-status.enum';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import type { KnowledgeArtifactEntity } from '../../domain/entities/knowledge-artifact.entity';
import type { KnowledgeChunkEntity } from '../../domain/entities/knowledge-chunk.entity';
import type { KnowledgeLabEntity } from '../../domain/entities/knowledge-lab.entity';
import type { KnowledgeNoteEntity } from '../../domain/entities/knowledge-note.entity';
import type { KnowledgeSourceEntity } from '../../domain/entities/knowledge-source.entity';

// --- Input Schemas ---

export const CreateLabSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  projectId: UuidSchema.nullable().optional(),
  tags: z.array(z.string()).optional(),
});

export const UpdateLabSchema = z.object({
  id: UuidSchema,
  name: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export const QueryLabByIdSchema = z.object({ id: UuidSchema });
export const QueryLabsSchema = z.object({ projectId: UuidSchema.nullable().optional() }).optional();
export const DeleteLabSchema = z.object({ id: UuidSchema });

export const AddSourceSchema = z.object({
  labId: UuidSchema,
  sourceType: z.enum(KnowledgeSourceType),
  name: z.string().min(1),
  uri: z.string().nullable().optional(),
  content: z.string().nullable().optional(),
  mimeType: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const RemoveSourceSchema = z.object({ id: UuidSchema });
export const ProcessSourceSchema = z.object({ id: UuidSchema });
export const QuerySourcesSchema = z.object({ labId: UuidSchema });

export const SearchKnowledgeSchema = z.object({
  labId: UuidSchema,
  query: z.string().min(1),
  limit: z.number().int().min(1).max(50).optional(),
  chunkTypes: z.array(z.enum(KnowledgeChunkType)).optional(),
});

export const CreateNoteSchema = z.object({
  labId: UuidSchema,
  title: z.string().min(1),
  content: z.string().min(1),
  proposedBy: z.string().nullable().optional(),
  sourceIds: z.array(UuidSchema).optional(),
  tags: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const UpdateNoteSchema = z.object({
  id: UuidSchema,
  title: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  status: z.enum(['proposed', 'accepted', 'rejected']).optional(),
  tags: z.array(z.string()).optional(),
});

export const QueryNotesSchema = z.object({
  labId: UuidSchema,
  status: z.string().optional(),
});

export const CreateArtifactSchema = z.object({
  labId: UuidSchema,
  artifactType: z.enum(KnowledgeArtifactType),
  title: z.string().min(1),
  content: z.string().min(1),
  sourceIds: z.array(UuidSchema).optional(),
  citations: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  createdBy: z.string().nullable().optional(),
});

export const QueryArtifactsSchema = z.object({ labId: UuidSchema });
export const DeleteNoteSchema = z.object({ id: UuidSchema });
export const DeleteArtifactSchema = z.object({ id: UuidSchema });

// --- Response Schemas ---

export const SourceResponseSchema = z.object({
  id: UuidSchema,
  labId: UuidSchema,
  sourceType: z.enum(KnowledgeSourceType),
  name: z.string(),
  uri: z.string().nullable(),
  status: z.enum(KnowledgeSourceStatus),
  mimeType: z.string().nullable(),
  chunkCount: z.number(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ChunkResponseSchema = z.object({
  id: UuidSchema,
  sourceId: UuidSchema,
  labId: UuidSchema,
  chunkType: z.enum(KnowledgeChunkType),
  content: z.string(),
  position: z.number(),
  heading: z.string().nullable(),
  entities: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
});

export const NoteResponseSchema = z.object({
  id: UuidSchema,
  labId: UuidSchema,
  title: z.string(),
  content: z.string(),
  status: z.enum(['proposed', 'accepted', 'rejected']),
  proposedBy: z.string().nullable(),
  sourceIds: z.array(UuidSchema),
  tags: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ArtifactResponseSchema = z.object({
  id: UuidSchema,
  labId: UuidSchema,
  artifactType: z.enum(KnowledgeArtifactType),
  title: z.string(),
  content: z.string(),
  sourceIds: z.array(UuidSchema),
  citations: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(['draft', 'published']),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const LabResponseSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  projectId: UuidSchema.nullable(),
  tags: z.array(z.string()),
  status: z.enum(['active', 'archived']),
  sourceCount: z.number(),
  artifactCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const LabDetailResponseSchema = LabResponseSchema.extend({
  sources: z.array(SourceResponseSchema),
  artifacts: z.array(ArtifactResponseSchema),
});

export const LabListResponseSchema = z.array(LabResponseSchema);
export const SourceListResponseSchema = z.array(SourceResponseSchema);
export const ChunkListResponseSchema = z.array(ChunkResponseSchema);
export const NoteListResponseSchema = z.array(NoteResponseSchema);
export const ArtifactListResponseSchema = z.array(ArtifactResponseSchema);

// --- Types ---

export type CreateLabInput = z.infer<typeof CreateLabSchema>;
export type UpdateLabInput = z.infer<typeof UpdateLabSchema>;
export type AddSourceInput = z.infer<typeof AddSourceSchema>;
export type SearchKnowledgeInput = z.infer<typeof SearchKnowledgeSchema>;
export type CreateNoteInput = z.infer<typeof CreateNoteSchema>;
export type UpdateNoteInput = z.infer<typeof UpdateNoteSchema>;
export type CreateArtifactInput = z.infer<typeof CreateArtifactSchema>;
export type LabResponse = z.infer<typeof LabResponseSchema>;
export type LabDetailResponse = z.infer<typeof LabDetailResponseSchema>;
export type SourceResponse = z.infer<typeof SourceResponseSchema>;
export type ChunkResponse = z.infer<typeof ChunkResponseSchema>;
export type NoteResponse = z.infer<typeof NoteResponseSchema>;
export type ArtifactResponse = z.infer<typeof ArtifactResponseSchema>;

// --- Formatters ---

export function toSourceResponse(entity: KnowledgeSourceEntity): SourceResponse {
  return {
    id: entity.id,
    labId: entity.labId,
    sourceType: entity.sourceType,
    name: entity.name,
    uri: entity.uri ?? null,
    status: entity.status,
    mimeType: entity.mimeType ?? null,
    chunkCount: entity.chunkCount,
    metadata: entity.metadata ?? null,
    errorMessage: entity.errorMessage ?? null,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
    updatedAt: entity.updatedAt?.toISOString() ?? new Date().toISOString(),
  };
}

export function toChunkResponse(entity: KnowledgeChunkEntity): ChunkResponse {
  return {
    id: entity.id,
    sourceId: entity.sourceId,
    labId: entity.labId,
    chunkType: entity.chunkType,
    content: entity.content,
    position: entity.position,
    heading: entity.heading ?? null,
    entities: entity.entities ?? [],
    metadata: entity.metadata ?? null,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
  };
}

export function toNoteResponse(entity: KnowledgeNoteEntity): NoteResponse {
  return {
    id: entity.id,
    labId: entity.labId,
    title: entity.title,
    content: entity.content,
    status: entity.status,
    proposedBy: entity.proposedBy ?? null,
    sourceIds: entity.sourceIds ?? [],
    tags: entity.tags ?? [],
    metadata: entity.metadata ?? null,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
    updatedAt: entity.updatedAt?.toISOString() ?? new Date().toISOString(),
  };
}

export function toArtifactResponse(entity: KnowledgeArtifactEntity): ArtifactResponse {
  return {
    id: entity.id,
    labId: entity.labId,
    artifactType: entity.artifactType,
    title: entity.title,
    content: entity.content,
    sourceIds: entity.sourceIds ?? [],
    citations: entity.citations ?? [],
    metadata: entity.metadata ?? null,
    status: entity.status,
    createdBy: entity.createdBy ?? null,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
    updatedAt: entity.updatedAt?.toISOString() ?? new Date().toISOString(),
  };
}

export function toLabResponse(entity: KnowledgeLabEntity): LabResponse {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description ?? null,
    projectId: entity.projectId ?? null,
    tags: entity.tags ?? [],
    status: entity.status,
    sourceCount: entity.sources?.length ?? 0,
    artifactCount: entity.artifacts?.length ?? 0,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
    updatedAt: entity.updatedAt?.toISOString() ?? new Date().toISOString(),
  };
}

export function toLabDetailResponse(entity: KnowledgeLabEntity): LabDetailResponse {
  return {
    ...toLabResponse(entity),
    sources: (entity.sources ?? []).map(toSourceResponse),
    artifacts: (entity.artifacts ?? []).map(toArtifactResponse),
  };
}
