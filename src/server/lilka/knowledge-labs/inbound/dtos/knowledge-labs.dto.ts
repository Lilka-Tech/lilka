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
import { knowledgeSourceUriError } from '../../domain/knowledge-source-input';

// --- Input Schemas ---

export const CreateLabSchema = z.object({
  name: z.string().trim().min(1, 'Knowledge Lab name is required'),
  description: z.string().nullable().optional(),
  projectId: UuidSchema,
  tags: z.array(z.string()).optional(),
});

export const UpdateLabSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  name: z.string().trim().min(1, 'Knowledge Lab name is required').optional(),
  description: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(['active', 'archived']).optional(),
  autoIngestConversations: z.boolean().optional(),
});

export const QueryLabByIdSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});
export const QueryLabsSchema = z.object({ projectId: UuidSchema });
export const DeleteLabSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});

export const AddSourceSchema = z
  .object({
    labId: UuidSchema,
    projectId: UuidSchema,
    sourceType: z.enum(KnowledgeSourceType),
    name: z.string().trim().min(1),
    uri: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
    mimeType: z.string().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .superRefine((input, context) => {
    const uriError = knowledgeSourceUriError(input.sourceType, input.uri);
    if (uriError) context.addIssue({ code: 'custom', path: ['uri'], message: uriError });
    if ([KnowledgeSourceType.TEXT, KnowledgeSourceType.CODE].includes(input.sourceType) && !input.content?.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['content'],
        message: `${input.sourceType} sources require non-empty content`,
      });
    }
    if ([KnowledgeSourceType.FILE, KnowledgeSourceType.URL, KnowledgeSourceType.REPOSITORY].includes(input.sourceType) && !input.uri?.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['uri'],
        message: `${input.sourceType} sources require a URI or project-relative path`,
      });
    }
    if (
      input.sourceType === KnowledgeSourceType.CONNECTOR &&
      (typeof input.metadata?.connectorId !== 'string' ||
        !input.metadata.connectorId.trim() ||
        typeof input.metadata?.toolName !== 'string' ||
        !input.metadata.toolName.trim())
    ) {
      context.addIssue({
        code: 'custom',
        path: ['metadata'],
        message: 'Connector sources require connectorId and toolName metadata',
      });
    }
  });

export const RemoveSourceSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});
export const ProcessSourceSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});
export const QuerySourcesSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
});
export const KnowledgePageInputSchema = z.object({
  projectId: UuidSchema,
  labId: UuidSchema,
  sourceId: UuidSchema.optional(),
  cursor: z.string().datetime().optional(),
  limit: z.number().int().min(1).max(100).default(25),
});

export const SearchKnowledgeSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
  query: z.string().trim().min(1),
  limit: z.number().int().min(1).max(50).optional(),
  chunkTypes: z.array(z.enum(KnowledgeChunkType)).optional(),
});
export const RetrieveKnowledgeSchema = SearchKnowledgeSchema.omit({
  chunkTypes: true,
});
export const KnowledgeCitationResponseSchema = z.object({
  labId: UuidSchema,
  sourceId: UuidSchema,
  sourceVersionId: UuidSchema.nullable(),
  chunkId: UuidSchema,
  sourceTitle: z.string(),
  location: z.record(z.string(), z.unknown()).nullable(),
  lexicalScore: z.number(),
  semanticScore: z.number().nullable(),
  score: z.number(),
  content: z.string(),
});
export const RetrieveKnowledgeResponseSchema = z.object({
  policyVersion: z.literal('knowledge-v2'),
  query: z.string(),
  labIds: z.array(UuidSchema),
  degradedMode: z.enum(['lexical', 'hybrid']),
  lexicalMode: z.enum(['fts5', 'like', 'none']),
  citations: z.array(KnowledgeCitationResponseSchema),
});

export const CreateNoteSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
  title: z.string().trim().min(1),
  content: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, 'Conteúdo não pode ser vazio'),
  proposedBy: z.string().nullable().optional(),
  sourceIds: z.array(UuidSchema).optional(),
  tags: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const UpdateNoteSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  title: z.string().trim().min(1).optional(),
  content: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, 'Conteúdo não pode ser vazio')
    .optional(),
  status: z.enum(['proposed', 'accepted', 'rejected']).optional(),
  tags: z.array(z.string()).optional(),
});

export const QueryNotesSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
  status: z.string().optional(),
});

export const CreateArtifactSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
  artifactType: z.enum(KnowledgeArtifactType),
  title: z.string().trim().min(1),
  content: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, 'Conteúdo não pode ser vazio'),
  sourceIds: z.array(UuidSchema).optional(),
  citations: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  createdBy: z.string().nullable().optional(),
});

export const QueryArtifactsSchema = z.object({
  labId: UuidSchema,
  projectId: UuidSchema,
});
export const DeleteNoteSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});
export const DeleteArtifactSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
});
export const IncorporateDerivedSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  kind: z.enum(['note', 'artifact']),
  createdBy: z.string().optional(),
});
export const IncorporateDerivedResponseSchema = z.object({
  sourceId: UuidSchema,
  reused: z.boolean(),
});
export const SourceVersionResponseSchema = z.object({
  id: UuidSchema,
  sourceId: UuidSchema,
  previousVersionId: UuidSchema.nullable(),
  status: z.enum(['pending', 'extracting', 'indexing', 'ready', 'failed', 'disabled']),
  contentHash: z.string(),
  parser: z.string(),
  parserVersion: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  errorMessage: z.string().nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export const IngestionJobResponseSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  labId: UuidSchema,
  sourceId: UuidSchema,
  sourceVersionId: UuidSchema.nullable(),
  status: z.enum(['pending', 'running', 'completed', 'failed', 'cancelled']),
  stage: z.string(),
  attempt: z.number(),
  progress: z.number(),
  nextAttemptAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const SourceVersionPageResponseSchema = z.object({
  items: z.array(SourceVersionResponseSchema),
  nextCursor: z.string().nullable(),
});
export const IngestionJobPageResponseSchema = z.object({
  items: z.array(IngestionJobResponseSchema),
  nextCursor: z.string().nullable(),
});

export const UpdateArtifactSchema = z.object({
  id: UuidSchema,
  projectId: UuidSchema,
  title: z.string().trim().min(1).optional(),
  content: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, 'Conteúdo não pode ser vazio')
    .optional(),
  status: z.enum(['draft', 'published']).optional(),
});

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
  projectId: UuidSchema,
  tags: z.array(z.string()),
  status: z.enum(['active', 'archived']),
  isDefault: z.boolean(),
  autoIngestConversations: z.boolean(),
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

const ProjectHistoryOriginSchema = z.enum(['dotagents', 'conversation', 'task', 'memory', 'chronicle']);

export const IngestProjectHistorySchema = z.object({
  projectId: UuidSchema,
  origins: z.array(ProjectHistoryOriginSchema).optional(),
  forceReprocessStale: z.boolean().optional(),
});

export const IngestProjectHistoryResponseSchema = z.object({
  labId: UuidSchema,
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  processed: z.number().int().nonnegative(),
});

export const QueryPendingIngestionSchema = z.object({ projectId: UuidSchema });

export const PendingIngestionResponseSchema = z.object({
  dotagents: z.number().int().nonnegative(),
  conversation: z.number().int().nonnegative(),
  task: z.number().int().nonnegative(),
  memory: z.number().int().nonnegative(),
  chronicle: z.number().int().nonnegative(),
});

const ProjectIndexOriginStatusSchema = z.object({
  indexed: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export const ProjectIndexStatusInputSchema = z.object({
  projectId: UuidSchema,
});

export const ProjectIndexStatusResponseSchema = z.object({
  labId: UuidSchema.nullable(),
  enabled: z.boolean(),
  autoIngestConversations: z.boolean(),
  totalSources: z.number().int().nonnegative(),
  readySources: z.number().int().nonnegative(),
  staleSources: z.number().int().nonnegative(),
  totalChunks: z.number().int().nonnegative(),
  lastIndexedAt: z.string().nullable(),
  byOrigin: z.object({
    dotagents: ProjectIndexOriginStatusSchema,
    conversation: ProjectIndexOriginStatusSchema,
    task: ProjectIndexOriginStatusSchema,
    memory: ProjectIndexOriginStatusSchema,
    chronicle: ProjectIndexOriginStatusSchema,
  }),
  retrievalMode: z.enum(['hybrid', 'lexical']),
  embeddingModel: z.string().nullable(),
  embeddingProvider: z.string().nullable(),
  embeddingDimension: z.number().int().positive().nullable(),
});

export const UpdateProjectIndexSettingsSchema = z.object({
  projectId: UuidSchema,
  enabled: z.boolean().optional(),
  autoIngestConversations: z.boolean().optional(),
});

export const ReindexProjectIndexSchema = z.object({
  projectId: UuidSchema,
  origins: z.array(ProjectHistoryOriginSchema).optional(),
});

export const SearchProjectIndexSchema = z.object({
  projectId: UuidSchema,
  query: z.string().trim().min(1),
  limit: z.number().int().min(1).max(20).optional(),
});

export const QueryKnowledgeGraphSchema = z.object({
  projectId: UuidSchema,
  labId: UuidSchema,
});

export const KnowledgeGraphResponseSchema = z.object({
  labId: UuidSchema,
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      degree: z.number().int().nonnegative(),
    }),
  ),
  edges: z.array(
    z.object({
      source: z.string(),
      target: z.string(),
      weight: z.number().int().positive(),
    }),
  ),
});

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
    projectId: entity.projectId,
    tags: entity.tags ?? [],
    status: entity.status,
    isDefault: entity.isDefault ?? false,
    autoIngestConversations: entity.autoIngestConversations ?? false,
    sourceCount: entity.sources?.length ?? 0,
    artifactCount: entity.artifacts?.length ?? 0,
    createdAt: entity.createdAt?.toISOString() ?? new Date().toISOString(),
    updatedAt: entity.updatedAt?.toISOString() ?? new Date().toISOString(),
  };
}

export const EmbeddingBackendSchema = z.enum(['ollama', 'openai-compatible', 'local-onnx']);

export const EmbeddingSettingsResponseSchema = z.object({
  modelId: z.string().nullable(),
  model: z.string().nullable(),
  providerId: z.string().nullable(),
  providerName: z.string().nullable(),
  credentialId: z.string().nullable(),
  backend: EmbeddingBackendSchema.nullable(),
  vectorStore: z
    .object({
      dimension: z.number().int().positive(),
      model: z.string(),
    })
    .nullable(),
  reprocessedRequired: z.boolean().optional(),
});

export const UpdateEmbeddingSettingsSchema = z.object({
  modelId: z.uuid().nullable(),
  credentialId: z.string().trim().max(200).nullable().optional(),
});

export const TestEmbeddingConnectionSchema = z
  .object({
    modelId: z.uuid().nullable().optional(),
    credentialId: z.string().trim().max(200).nullable().optional(),
  })
  .optional();

export const EmbeddingTestResponseSchema = z.object({
  available: z.boolean(),
  backend: EmbeddingBackendSchema.nullable(),
  model: z.string().nullable(),
  dimension: z.number().int().positive().nullable(),
  latencyMs: z.number().int().nonnegative(),
  error: z.string().nullable(),
});

export function toLabDetailResponse(entity: KnowledgeLabEntity): LabDetailResponse {
  return {
    ...toLabResponse(entity),
    sources: (entity.sources ?? []).map(toSourceResponse),
    artifacts: (entity.artifacts ?? []).map(toArtifactResponse),
  };
}
