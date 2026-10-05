import { z } from 'zod';
import type { CurationStageBindings } from './history.types';

export const MemoryEngineStageKindSchema = z.enum(['extraction', 'consolidation', 'retrieval', 'maintenance']);
export const MemoryEngineExecutorSchema = z.enum(['memory.extract.v1', 'memory.consolidate.v1', 'memory.retrieve.v1', 'memory.maintain.v1']);
export const MemoryEngineStageSchema = z
  .object({
    kind: MemoryEngineStageKindSchema,
    executor: MemoryEngineExecutorSchema,
    prompt: z.string().max(24000),
    modelRef: z.string().uuid().nullable().optional(),
    options: z
      .object({
        maxCandidates: z.number().int().min(1).max(100).optional(),
        maxCharacters: z.number().int().min(1000).max(100000).optional(),
        maxResults: z.number().int().min(1).max(100).optional(),
        minSources: z.number().int().min(1).max(20).optional(),
        agencyId: z.string().uuid().optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((stage, context) => {
    const expected = {
      extraction: 'memory.extract.v1',
      consolidation: 'memory.consolidate.v1',
      retrieval: 'memory.retrieve.v1',
      maintenance: 'memory.maintain.v1',
    };
    if (stage.executor !== expected[stage.kind]) context.addIssue({ code: z.ZodIssueCode.custom, message: 'Executor does not match stage kind' });
  });
export const MemoryEngineDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    stages: z.array(MemoryEngineStageSchema).min(1).max(4),
    selection: z.object({ minimumSources: z.number().int().min(1).max(20), allowHypotheses: z.boolean(), personalKnowledge: z.boolean() }).strict(),
    retrieval: z
      .object({ strategy: z.literal('text-v1'), maxResults: z.number().int().min(1).max(100), maxCharacters: z.number().int().min(1000).max(24000) })
      .strict(),
  })
  .strict()
  .superRefine((document, context) => {
    if (new TextEncoder().encode(JSON.stringify(document)).length > 96 * 1024)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Engine document exceeds portable byte budget' });
    if (new Set(document.stages.map((stage) => stage.kind)).size !== document.stages.length)
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate engine stage' });
  });
export const MemoryEngineConfigurationSchema = z
  .object({
    enabled: z.boolean().default(true),
    maxCandidates: z.number().int().min(1).max(100).default(30),
    maxCharacters: z.number().int().min(1000).max(100000).default(24000),
  })
  .strict();
export type MemoryEngineDocument = z.infer<typeof MemoryEngineDocumentSchema>;
export type MemoryEngineConfiguration = z.infer<typeof MemoryEngineConfigurationSchema>;
export type MemoryEngineStage = z.infer<typeof MemoryEngineStageSchema>;
export const MemoryRecordMetadataSchema = z
  .object({
    kind: z.enum(['preference', 'context', 'decision', 'procedure', 'correction']),
    validity: z.enum(['current', 'superseded', 'review']),
    claims: z
      .array(
        z
          .object({
            text: z.string().min(1).max(10000),
            sourceIds: z.array(z.string().uuid()).max(100),
            basis: z.enum(['observation', 'user-declaration', 'decision', 'hypothesis']),
          })
          .strict(),
      )
      .max(100),
    domainId: z.string().uuid().optional(),
    skillIds: z.array(z.string().uuid()).max(100).optional(),
    relatedRecordIds: z.array(z.string().uuid()).max(100).optional(),
    supersedes: z.array(z.string().uuid()).max(100).optional(),
    verifiedAt: z.string().datetime().optional(),
    promotedProposalId: z.string().uuid().optional(),
  })
  .strict();
export type MemoryRecordMetadata = z.infer<typeof MemoryRecordMetadataSchema>;
export interface MemoryEngineDefinition {
  id: string;
  ownerType: 'system' | 'user' | 'project';
  templateId?: string;
  ownerId: string | null;
  name: string;
  createdAt: string;
}
export interface MemoryEngineRevision {
  id: string;
  engineId: string;
  number: number;
  document: MemoryEngineDocument;
  digest: string;
  executionBindings?: CurationStageBindings;
  createdAt: string;
}
export interface MemoryEngineBinding {
  scope: string;
  engineId: string;
  revisionId: string;
  revision: number;
  configuration: MemoryEngineConfiguration;
  updatedAt: string;
}
export interface MemoryEngineEffective {
  binding: MemoryEngineBinding;
  definition: MemoryEngineDefinition;
  revision: MemoryEngineRevision;
}
export interface MemoryEngineDraft {
  id: string;
  scope: string;
  engineId: string;
  document: MemoryEngineDocument;
  sourceRevisionId?: string;
  executionBindings?: CurationStageBindings;
  digest: string;
  revision: number;
  baseBindingRevision: number;
  baseRevisionId: string;
  state: 'draft' | 'published';
  createdAt: string;
  updatedAt: string;
}
export interface MemoryEngineEvaluation {
  id: string;
  scope: string;
  draftId: string;
  draftDigest: string;
  draftRevision: number;
  fixtureVersion: string;
  passed: boolean;
  report: Record<string, unknown>;
  createdAt: string;
}
export interface MemoryEngineRun {
  id: string;
  scope: string;
  originKey: string;
  principalId: string;
  sourceIds: string[];
  sourcesAttached?: boolean;
  originRunId: string | null;
  kind: z.infer<typeof MemoryEngineStageKindSchema>;
  engineId: string;
  revisionId: string;
  bindingRevision: number;
  snapshot: { document: MemoryEngineDocument; configuration: MemoryEngineConfiguration; executionBindings?: CurationStageBindings };
  state: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  revision: number;
  checkpoint: Record<string, unknown>;
  cost: number;
  createdAt: string;
  updatedAt: string;
}
export const MEMORY_ENGINE_PORTABLE_PATH = 'memory-engines/active.json';
export const PortableMemoryEngineSchema = z
  .object({
    schemaVersion: z.literal(1),
    document: MemoryEngineDocumentSchema,
    configuration: MemoryEngineConfigurationSchema,
    dependencies: z.array(z.object({ kind: z.enum(['model', 'agency']), ref: z.string().uuid(), resolved: z.literal(false) }).strict()).max(20),
  })
  .strict();

export interface MemoryEnginePortableImport {
  scope: string;
  draftId: string;
  digest: string;
  documentDigest: string;
  text: string;
  dependencies: z.infer<typeof PortableMemoryEngineSchema>['dependencies'];
  state: 'pending-review';
  createdAt: string;
}
