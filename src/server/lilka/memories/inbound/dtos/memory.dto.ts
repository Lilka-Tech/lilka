import { z } from 'zod';
import { MemoryPolicyConfigSchema } from '@/server/shared/dotagents/dotagents-memory.schema';
import { MemoryBackendKind, MemoryStoreScopeType } from '../../domain/memory-runtime.types';

export const MemoryRuntimeTargetSchema = z.object({
  backend: z.literal(MemoryBackendKind.OPERATIONAL),
  scopeType: z.enum(MemoryStoreScopeType),
  projectId: z.uuid().nullable().optional(),
});

export const BuildMemoryContextSchema = z.object({
  projectId: z.uuid().nullable().optional(),
  conversationId: z.uuid().nullable().optional(),
  query: z.string().optional(),
  expectedPrincipal: z.string().min(1).optional(),
});

export const BuildMemoryContextResponseSchema = z.object({
  context: z.string(),
  warnings: z
    .array(
      z.object({
        scopeType: z.enum(['user', 'project']),
        scopeId: z.string(),
        reason: z.string(),
        code: z.enum(['budget-exceeded', 'account-changed', 'unavailable', 'migration-required']).optional(),
        omitted: z.number().int().nonnegative().optional(),
        budget: z.number().nonnegative().optional(),
        recovery: z.enum(['memory_read', 'refresh', 'memory-settings']).optional(),
      }),
    )
    .optional(),
});

export type MemoryRuntimeTargetInput = z.infer<typeof MemoryRuntimeTargetSchema>;
export type BuildMemoryContextInput = z.infer<typeof BuildMemoryContextSchema>;

/** The desktop server selects ownership; expectedPrincipal only rejects stale-account requests. */
export const NativeMemoryTargetSchema = z.object({
  scopeType: z.enum(MemoryStoreScopeType),
  projectId: z.uuid().nullable().optional(),
  /** Assertion only: never selects a private partition. */
  expectedPrincipal: z.string().min(1).optional(),
});
export type NativeMemoryTargetInput = z.infer<typeof NativeMemoryTargetSchema>;
export const NativeMemoryRecordSchema = z.object({
  id: z.string(),
  path: z.string(),
  body: z.string(),
  title: z.string(),
  revision: z.number().int(),
  digest: z.string(),
  deleted: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const NativeMemoryListSchema = NativeMemoryTargetSchema.extend({
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export const NativeMemoryListResponseSchema = z.object({ records: z.array(NativeMemoryRecordSchema), total: z.number() });
export const NativeMemoryReadSchema = NativeMemoryTargetSchema.extend({ path: z.string().min(1) });
export const NativeMemoryWriteSchema = NativeMemoryReadSchema.extend({
  body: z.string(),
  title: z.string().max(300).optional(),
  expectedRevision: z.number().int().nonnegative(),
  requestKey: z.string().optional(),
});
export const NativeMemoryDeleteSchema = NativeMemoryReadSchema.extend({ expectedRevision: z.number().int().positive() });
export const NativeMemoryMoveSchema = NativeMemoryDeleteSchema.extend({ toPath: z.string().min(1) });
export const NativeMemorySearchSchema = NativeMemoryListSchema.extend({ query: z.string().min(1) });
export const NativeMemoryConflictSchema = NativeMemoryReadSchema.extend({
  resolution: z.enum(['database', 'file']),
  expectedRevision: z.number().int().nonnegative().optional(),
});
export const NativeMemoryStatusSchema = z.object({
  root: z.string().nullable(),
  enabled: z.boolean(),
  pending: z.number(),
  errors: z.array(z.string()),
  conflicts: z.array(z.object({ path: z.string(), database: NativeMemoryRecordSchema.nullable(), file: z.string().nullable() })),
});

export const NativeMemoryInjectionSchema = NativeMemoryTargetSchema.extend({ enabled: z.boolean() });
export const NativeMemoryConfigurationConflictSchema = z.object({
  pending: z.boolean(),
  disabledAgents: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const NativeMemoryInjectionResponseSchema = z.object({
  enabled: z.boolean(),
  configurationConflict: NativeMemoryConfigurationConflictSchema.optional(),
});

export const NativeMemoryMigrationPreviewSchema = z.object({
  configurationConflict: NativeMemoryConfigurationConflictSchema,
  scope: z.string(),
  conflicts: z.number().int().nonnegative(),
  files: z.array(
    z.object({
      source: z.string(),
      path: z.string(),
      digest: z.string(),
      status: z.enum(['pending', 'imported', 'conflict']),
      body: z.string(),
    }),
  ),
});
export const NativeMemoryMigrationResponseSchema = z.object({
  imported: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  conflicts: z.number().int().nonnegative(),
  backupRoot: z.string(),
  projection: NativeMemoryStatusSchema,
});
export const NativeMemoryMigrationResolveSchema = NativeMemoryReadSchema.extend({
  source: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  expectedRevision: z.number().int().nonnegative(),
});

export const DotAgentsMemoryScopeTargetSchema = z.object({
  projectId: z.uuid().optional(),
  scope: z.enum(['user', 'project', 'subproject']).default('project'),
  subprojectPath: z.string().trim().min(1).max(512).optional(),
});
export type DotAgentsMemoryScopeTargetInput = z.infer<typeof DotAgentsMemoryScopeTargetSchema>;

export const DotAgentsMemoryPolicySourceSchema = z.object({ scope: z.string(), path: z.string(), exists: z.boolean() });
export const DotAgentsMemoryPolicyResponseSchema = z.object({
  config: MemoryPolicyConfigSchema,
  sources: z.array(DotAgentsMemoryPolicySourceSchema),
});
export const DotAgentsMemoryPolicyWriteSchema = DotAgentsMemoryScopeTargetSchema.extend({ config: MemoryPolicyConfigSchema });
export const DotAgentsMemoryPolicyWriteResponseSchema = z.object({ path: z.string(), config: MemoryPolicyConfigSchema });
export const DotAgentsMemoryTreeResponseSchema = z.object({
  root: z.string(),
  facts: z.array(z.string()),
  domains: z.array(z.object({ slug: z.string(), hasOverview: z.boolean() })),
  workHistoryBytes: z.number().int().nonnegative(),
});

export interface MemoryDirectoryEntryDto {
  kind: 'directory' | 'file';
  name: string;
  relativePath: string;
  sizeBytes?: number;
  updatedAt?: string;
  children?: MemoryDirectoryEntryDto[];
}

export const MemoryDirectoryEntrySchema: z.ZodType<MemoryDirectoryEntryDto> = z.lazy(() =>
  z.object({
    kind: z.enum(['directory', 'file']),
    name: z.string(),
    relativePath: z.string(),
    sizeBytes: z.number().int().nonnegative().optional(),
    updatedAt: z.string().optional(),
    children: z.array(MemoryDirectoryEntrySchema).optional(),
  }),
);

export const MemoryDirectoryTreeResponseSchema = z.object({
  root: z.string(),
  entries: z.array(MemoryDirectoryEntrySchema),
});

export const MemoryDirectoryFilePathSchema = DotAgentsMemoryScopeTargetSchema.extend({
  relativePath: z.string().min(1).max(512),
});

export const MemoryDirectoryFileReadResponseSchema = z
  .object({
    relativePath: z.string(),
    content: z.string(),
    sizeBytes: z.number().int().nonnegative(),
    updatedAt: z.string(),
  })
  .nullable();

export const MemoryDirectoryFileWriteSchema = MemoryDirectoryFilePathSchema.extend({
  content: z.string(),
});

export const MemoryDirectoryFileWriteResponseSchema = z.object({
  relativePath: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  updatedAt: z.string(),
});

export const MemoryDirectoryCreateResponseSchema = z.object({
  relativePath: z.string(),
});

export const MemoryDirectoryDeleteResponseSchema = z.object({
  deleted: z.boolean(),
});

export const ExternalMemoryImportInputSchema = DotAgentsMemoryScopeTargetSchema.extend({
  sourcePath: z.string().trim().min(1).max(1024).optional(),
});

export const ExternalMemoryImportResponseSchema = z.object({
  targetAgentsRoot: z.string(),
  importedFiles: z.array(z.string()),
  updatedAgentsMd: z.boolean(),
  updatedBriefMd: z.boolean(),
  workFiles: z.array(z.string()),
  skippedDuplicates: z.number().int().nonnegative(),
});
