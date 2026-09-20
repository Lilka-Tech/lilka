import { z } from 'zod';

export const CUSTOM_TOOL_ARTIFACT_VERSION = 1 as const;
export const ToolRuntimeNameSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z_][A-Za-z0-9_-]*$/);
export const ToolRefSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[a-z0-9][a-z0-9._:/-]*$/);
const JsonSchema = z.record(z.string(), z.unknown());

export const ToolPermissionManifestSchema = z
  .object({
    network: z
      .object({
        hosts: z.array(z.string().min(1).max(253)).max(128).default([]),
        protocols: z
          .array(z.enum(['http', 'https']))
          .min(1)
          .default(['https']),
        methods: z
          .array(z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']))
          .min(1)
          .default(['GET']),
        allowRedirects: z.boolean().default(false),
        allowPrivate: z.boolean().default(false),
      })
      .default({ hosts: [], protocols: ['https'], methods: ['GET'], allowRedirects: false, allowPrivate: false }),
    filesystem: z.enum(['none', 'read', 'write']).default('none'),
    subprocess: z.boolean().default(false),
    secrets: z
      .array(
        z
          .string()
          .min(1)
          .max(128)
          .regex(/^[A-Z][A-Z0-9_]*$/),
      )
      .max(128)
      .default([]),
    limits: z
      .object({
        timeoutMs: z.number().int().min(100).max(120_000).default(30_000),
        memoryMiB: z.number().int().min(16).max(4096).default(256),
        maxInputBytes: z
          .number()
          .int()
          .min(1_024)
          .max(10 * 1024 * 1024)
          .default(1024 * 1024),
        maxOutputBytes: z
          .number()
          .int()
          .min(1_024)
          .max(10 * 1024 * 1024)
          .default(1024 * 1024),
        maxConcurrency: z.number().int().min(1).max(32).default(1),
      })
      .default({ timeoutMs: 30_000, memoryMiB: 256, maxInputBytes: 1024 * 1024, maxOutputBytes: 1024 * 1024, maxConcurrency: 1 }),
  })
  .strict();

const TemplateValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(TemplateValueSchema), z.record(z.string(), TemplateValueSchema)]),
);

export const HttpToolExecutorSchema = z
  .object({
    type: z.literal('http'),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']).default('GET'),
    url: z.string().url().max(4096),
    headers: z.record(z.string().max(256), z.string().max(8192)).default({}),
    query: z.record(z.string().max(256), z.string().max(8192)).default({}),
    body: TemplateValueSchema.optional(),
    responseType: z.enum(['json', 'text', 'binary']).default('json'),
    allowRedirects: z.boolean().default(false),
    maxRedirects: z.number().int().min(0).max(10).default(3),
  })
  .strict();

export const McpToolExecutorSchema = z
  .object({
    type: z.literal('mcp'),
    serverRequirementRef: ToolRefSchema,
    remoteToolName: z.string().min(1).max(256),
    input: TemplateValueSchema.optional(),
  })
  .strict();

export const CompositionNodeSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[A-Za-z_][A-Za-z0-9_-]*$/),
    toolRef: ToolRefSchema,
    dependsOn: z.array(z.string().min(1).max(100)).max(64).default([]),
    input: TemplateValueSchema.optional(),
    retries: z.number().int().min(0).max(5).default(0),
  })
  .strict();
export const CompositionToolExecutorSchema = z.object({ type: z.literal('composition'), nodes: z.array(CompositionNodeSchema).min(1).max(128) }).strict();

export const CognitiveRuntimeToolExecutorSchema = z
  .object({
    type: z.literal('cognitive-runtime'),
    behaviorKey: z.enum([
      'agent-controller',
      'memory-context',
      'knowledge-context',
      'context-filter',
      'tool-routing',
      'reasoning-auxiliary',
      'generation-auxiliary',
      'coding-auxiliary',
      'memory-write-tool',
      'subagent-delegation',
      'workflow-transition',
    ]),
    modelId: z.string().uuid().optional(),
  })
  .strict();

export const ScriptToolExecutorSchema = z
  .object({
    type: z.literal('script'),
    runtime: z.enum(['typescript', 'python']),
    entrypoint: z
      .string()
      .min(1)
      .max(1024)
      .refine((value) => !value.startsWith('/') && !value.split(/[\\/]/).includes('..')),
    files: z.record(z.string().min(1).max(1024), z.string().max(1024 * 1024)).refine((files) => Object.keys(files).length <= 128),
  })
  .strict();

export const CustomToolExecutorSchema = z.discriminatedUnion('type', [
  HttpToolExecutorSchema,
  McpToolExecutorSchema,
  CompositionToolExecutorSchema,
  CognitiveRuntimeToolExecutorSchema,
  ScriptToolExecutorSchema,
]);

export const ToolCompatibilitySchema = z
  .object({
    platforms: z
      .array(z.enum(['darwin', 'linux', 'win32']))
      .min(1)
      .default(['darwin', 'linux', 'win32']),
    minLilkaVersion: z.string().max(100).nullable().default(null),
    enforcement: z.partialRecord(z.enum(['darwin', 'linux', 'win32']), z.enum(['enforced', 'degraded', 'unsupported'])).default({}),
  })
  .strict();

export const ToolArtifactV1Schema = z
  .object({
    schemaVersion: z.literal(CUSTOM_TOOL_ARTIFACT_VERSION),
    type: z.literal('tool'),
    ref: ToolRefSchema,
    name: z.string().min(1).max(200),
    runtimeName: ToolRuntimeNameSchema,
    description: z.string().min(1).max(20_000),
    version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
    inputSchema: JsonSchema.default({ type: 'object', properties: {} }),
    outputSchema: JsonSchema.nullable().default(null),
    executor: CustomToolExecutorSchema,
    permissions: ToolPermissionManifestSchema.default({
      network: { hosts: [], protocols: ['https'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: { timeoutMs: 30_000, memoryMiB: 256, maxInputBytes: 1024 * 1024, maxOutputBytes: 1024 * 1024, maxConcurrency: 1 },
    }),
    compatibility: ToolCompatibilitySchema.default({ platforms: ['darwin', 'linux', 'win32'], minLilkaVersion: null, enforcement: {} }),
    publisher: z.string().max(200).nullable().default(null),
    source: z
      .discriminatedUnion('type', [
        z.object({ type: z.literal('local') }),
        z.object({
          type: z.literal('marketplace'),
          catalog: z.enum(['public', 'paid']),
          listingId: z.string().min(1),
          digest: z.string().regex(/^[a-f0-9]{64}$/i),
        }),
      ])
      .default({ type: 'local' }),
  })
  .strict()
  .superRefine((tool, context) => {
    if (tool.executor.type !== 'composition') return;
    const ids = new Set(tool.executor.nodes.map((node) => node.id));
    if (ids.size !== tool.executor.nodes.length) context.addIssue({ code: 'custom', message: 'Composition node ids must be unique' });
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const byId = new Map(tool.executor.nodes.map((node) => [node.id, node]));
    const visit = (id: string): boolean => {
      if (visiting.has(id)) return false;
      if (visited.has(id)) return true;
      visiting.add(id);
      const node = byId.get(id);
      if (!node || node.dependsOn.some((dep) => !ids.has(dep) || !visit(dep))) return false;
      visiting.delete(id);
      visited.add(id);
      return true;
    };
    if (tool.executor.nodes.some((node) => !visit(node.id)))
      context.addIssue({ code: 'custom', message: 'Composition must be an acyclic graph with valid dependencies' });
  });

export const ToolPackArtifactV1Schema = z
  .object({
    schemaVersion: z.literal(CUSTOM_TOOL_ARTIFACT_VERSION),
    type: z.literal('toolPack'),
    ref: ToolRefSchema,
    name: z.string().min(1).max(200),
    description: z.string().min(1).max(20_000),
    version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
    tools: z.array(ToolArtifactV1Schema).min(1).max(128),
    permissions: ToolPermissionManifestSchema.default({
      network: { hosts: [], protocols: ['https'], methods: ['GET'], allowRedirects: false, allowPrivate: false },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: { timeoutMs: 30_000, memoryMiB: 256, maxInputBytes: 1024 * 1024, maxOutputBytes: 1024 * 1024, maxConcurrency: 1 },
    }),
    compatibility: ToolCompatibilitySchema.default({ platforms: ['darwin', 'linux', 'win32'], minLilkaVersion: null, enforcement: {} }),
    publisher: z.string().max(200).nullable().default(null),
  })
  .strict()
  .superRefine((pack, context) => {
    const refs = pack.tools.map((tool) => tool.ref);
    const names = pack.tools.map((tool) => tool.runtimeName);
    if (new Set(refs).size !== refs.length) context.addIssue({ code: 'custom', message: 'Tool refs must be unique inside a pack' });
    if (new Set(names).size !== names.length) context.addIssue({ code: 'custom', message: 'Tool runtime names must be unique inside a pack' });
  });

export const MarketplaceToolArtifactSchema = z.union([ToolArtifactV1Schema, ToolPackArtifactV1Schema]);
export type ToolArtifactV1 = z.infer<typeof ToolArtifactV1Schema>;
export type ToolPackArtifactV1 = z.infer<typeof ToolPackArtifactV1Schema>;
export type CustomToolExecutor = z.infer<typeof CustomToolExecutorSchema>;
export type ToolPermissionManifest = z.infer<typeof ToolPermissionManifestSchema>;

export function canonicalToolArtifactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalToolArtifactValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalToolArtifactValue(item)]),
  );
}
