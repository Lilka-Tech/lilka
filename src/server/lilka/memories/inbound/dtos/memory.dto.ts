import { z } from 'zod';
import { MemoryBackendKind, MemoryRuntimeStatus, MemoryStoreScopeType } from '../../domain/memory-runtime.types';

const JsonRecordSchema = z.record(z.string(), z.unknown());

export const MemoryRuntimeTargetSchema = z.object({
  backend: z.literal(MemoryBackendKind.OPERATIONAL),
  scopeType: z.enum(MemoryStoreScopeType),
  projectId: z.uuid().nullable().optional(),
});

export const MemoryRuntimeInstallSchema = z.object({ backend: z.literal(MemoryBackendKind.OPERATIONAL) });

export const MemoryRuntimeInstallResponseSchema = z.object({
  backend: z.enum(MemoryBackendKind),
  version: z.string(),
  command: z.string(),
  installRoot: z.string(),
});

export const MemoryRuntimeBindingSchema = z.object({
  backend: z.enum(MemoryBackendKind),
  scopeType: z.enum(MemoryStoreScopeType),
  scopeId: z.string(),
  dataDir: z.string(),
  runtimeVersion: z.string(),
  status: z.enum(MemoryRuntimeStatus),
  processKey: z.string(),
  wikiRoot: z.string().nullable().optional(),
  portableWikiMode: z.enum(['stopped-store-bridge', 'direct-external-wiki']).nullable().optional(),
});

export const ExecuteMemoryRuntimeOperationSchema = MemoryRuntimeTargetSchema.extend({ operation: z.string().min(1), arguments: JsonRecordSchema.optional() });
export type ExecuteMemoryRuntimeOperationInput = z.infer<typeof ExecuteMemoryRuntimeOperationSchema>;
export const MemoryRuntimeOperationResponseSchema = z.object({ content: z.unknown() });

export const MemoryRuntimeToolsSchema = z.object({
  binding: MemoryRuntimeBindingSchema,
  tools: z.array(
    z.object({
      name: z.string(),
      description: z.string().optional(),
      inputSchema: JsonRecordSchema,
      access: z.enum(['read', 'write']),
    }),
  ),
});

export const MemoryRuntimeOverviewSchema = z.object({
  backend: z.enum(MemoryBackendKind),
  operation: z.string(),
  content: z.string(),
  initialization: z.object({ source: z.literal('lilka'), state: z.literal('new') }).optional(),
});

export const BuildMemoryContextSchema = z.object({
  projectId: z.uuid().nullable().optional(),
  conversationId: z.uuid().nullable().optional(),
  query: z.string().optional(),
});

export const BuildMemoryContextResponseSchema = z.object({ context: z.string() });

export const ExportProjectMemorySchema = z.object({ projectId: z.uuid() });
export const ExportProjectMemoryResponseSchema = z.object({
  projectId: z.string(),
  backends: z.array(z.object({ backend: z.enum(MemoryBackendKind), files: z.number().int().nonnegative(), skipped: z.boolean() })),
});
export type ExportProjectMemoryInput = z.infer<typeof ExportProjectMemorySchema>;

export type MemoryRuntimeTargetInput = z.infer<typeof MemoryRuntimeTargetSchema>;
export type MemoryRuntimeInstallInput = z.infer<typeof MemoryRuntimeInstallSchema>;
export type BuildMemoryContextInput = z.infer<typeof BuildMemoryContextSchema>;
