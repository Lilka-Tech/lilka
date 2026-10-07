import { z } from 'zod';
import { MemoryCandidateInputSchema } from '../../domain/memory-candidate.types';
import { MemoryEngineConfigurationSchema, MemoryEngineDocumentSchema } from '../../domain/memory-engine.types';
import { NativeMemoryTargetSchema } from './memory.dto';
export const EngineTargetSchema = NativeMemoryTargetSchema;
export const EngineDefinitionSchema = z.object({
  id: z.string(),
  ownerType: z.enum(['system', 'user', 'project']),
  ownerId: z.string().nullable(),
  name: z.string(),
  createdAt: z.string(),
});
export const EngineRevisionSchema = z.object({
  id: z.string(),
  engineId: z.string(),
  number: z.number(),
  executionBindings: z.array(z.record(z.string(), z.unknown())).optional(),
  document: MemoryEngineDocumentSchema,
  digest: z.string(),
  createdAt: z.string(),
});
export const EngineBindingSchema = z.object({
  scope: z.string(),
  engineId: z.string(),
  revisionId: z.string(),
  revision: z.number(),
  configuration: MemoryEngineConfigurationSchema,
  updatedAt: z.string(),
});
export const EngineEffectiveSchema = z.object({
  binding: EngineBindingSchema,
  definition: EngineDefinitionSchema,
  revision: EngineRevisionSchema,
});
export const EngineDraftSchema = z.object({
  id: z.string(),
  scope: z.string(),
  engineId: z.string(),
  document: MemoryEngineDocumentSchema,
  digest: z.string(),
  revision: z.number(),
  baseBindingRevision: z.number(),
  baseRevisionId: z.string(),
  sourceRevisionId: z.string().optional(),
  executionBindings: z.array(z.record(z.string(), z.unknown())).optional(),
  state: z.enum(['draft', 'published']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const EngineEvaluationSchema = z.object({
  id: z.string(),
  scope: z.string(),
  draftId: z.string(),
  draftDigest: z.string(),
  draftRevision: z.number(),
  fixtureVersion: z.string(),
  passed: z.boolean(),
  report: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export const EngineCreateDraftSchema = EngineTargetSchema.extend({
  document: MemoryEngineDocumentSchema.optional(),
  name: z.string().min(1).max(300).optional(),
});
export const EngineUpdateDraftSchema = EngineTargetSchema.extend({
  draftId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  document: MemoryEngineDocumentSchema,
});
export const EngineDraftIdSchema = EngineTargetSchema.extend({
  draftId: z.uuid(),
});
export const EngineConfigurationUpdateSchema = EngineTargetSchema.extend({
  expectedRevision: z.number().int().positive(),
  configuration: MemoryEngineConfigurationSchema,
});
export const EngineCandidateSchema = z.object({
  id: z.string(),
  scope: z.string(),
  runId: z.string(),
  batchId: z.string(),
  principalId: z.string(),
  sourceIds: z.array(z.string()),
  state: z.enum(['pending', 'consolidated', 'discarded', 'awaiting-resolution']),
  revision: z.number(),
  dedupeKey: z.string(),
  input: MemoryCandidateInputSchema.nullable(),
  result: z
    .object({
      recordId: z.string().optional(),
      revision: z.number().optional(),
      proposalId: z.string().optional(),
      reason: z.string().optional(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const EngineCandidatesInputSchema = EngineTargetSchema.extend({
  state: z.enum(['pending', 'consolidated', 'discarded', 'awaiting-resolution']).optional(),
  offset: z.number().int().nonnegative().default(0),
  limit: z.number().int().min(1).max(100).default(30),
});
export const EngineCandidatesSchema = z.object({
  records: z.array(EngineCandidateSchema),
  total: z.number(),
});
export const EngineDomainSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  skillIds: z.array(z.string()),
  revision: z.number(),
});
export const EngineDomainInputSchema = EngineTargetSchema.extend({
  id: z.uuid().optional(),
  name: z.string().min(1).max(300),
  skillIds: z.array(z.uuid()).max(20),
  expectedRevision: z.number().int().nonnegative(),
});
export const EngineMigrationPreviewSchema = z.object({
  digest: z.string(),
  customized: z.boolean(),
  pending: z.boolean(),
  agencies: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      steps: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          stage: z.string().nullable(),
          prompt: z.string(),
          agentPrompt: z.string(),
          modelId: z.string().nullable(),
        }),
      ),
    }),
  ),
  hooks: z.array(
    z.object({
      id: z.string(),
      event: z.string(),
      enabled: z.boolean(),
      revision: z.number(),
      actions: z.array(
        z.object({
          id: z.string(),
          enabled: z.boolean(),
          kind: z.string(),
          config: z.unknown(),
        }),
      ),
    }),
  ),
  checkpoint: z
    .object({
      decision: z.enum(['defaults', 'preserve']),
      draftId: z.string().nullable(),
      createdAt: z.string(),
    })
    .nullable(),
  historyReplay: z.literal(false),
});
export const EngineMigrationInputSchema = EngineTargetSchema.extend({
  expectedDigest: z.string(),
  decision: z.enum(['defaults', 'preserve']),
  agencyId: z.uuid().optional(),
});
export const EngineProjectionStatusSchema = z.object({
  root: z.string().nullable(),
  path: z.string(),
  enabled: z.boolean(),
  pending: z.number(),
  requiresReview: z.boolean(),
  draftId: z.string().nullable(),
  dependencies: z.array(z.object({ kind: z.string(), ref: z.string(), resolved: z.boolean() })),
  conflict: z.object({ database: z.string().nullable(), file: z.string().nullable() }).nullable(),
  errors: z.array(z.string()),
});
export const EngineProjectionResolveSchema = EngineTargetSchema.extend({
  resolution: z.enum(['database', 'file']),
  expectedBindingRevision: z.number().int().positive(),
});
export const EngineRollbackSchema = EngineTargetSchema.extend({
  revisionId: z.string().min(1),
});

export const EngineCandidateResolveSchema = EngineTargetSchema.extend({
  id: z.uuid(),
  expectedRevision: z.number().int().positive(),
  resolution: z.enum(['retry', 'discard']),
  revisedInput: MemoryCandidateInputSchema.optional(),
});
