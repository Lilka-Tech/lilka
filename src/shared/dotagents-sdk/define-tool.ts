import { z } from 'zod';
import type { DotAgentsContext, DotAgentsModelsConfig } from './context.types';
import type { DotAgentsHostCapabilityName, PickHostCapabilities } from './host-capabilities.types';

export const DOTAGENTS_TOOL_BRAND = 'dotagents.tool.v1' as const;
export const DOTAGENTS_TOOL_PACK_BRAND = 'dotagents.tool-pack.v1' as const;

export type DotAgentsToolRuntime = 'in-process' | 'sandbox';

export type DotAgentsToolExecuteResult<TOutput> = Promise<TOutput> | TOutput | AsyncGenerator<unknown, TOutput, unknown>;

export interface DotAgentsToolSpec<
  TInputSchema extends z.ZodType = z.ZodObject<z.ZodRawShape>,
  TOutput = unknown,
  TCaps extends readonly DotAgentsHostCapabilityName[] = readonly [],
> {
  readonly name: string;
  readonly description: string;
  readonly pack?: string;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly readOnly?: boolean;
  readonly requiresApproval?: boolean;
  readonly directExpose?: boolean;
  readonly runtime?: DotAgentsToolRuntime;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly env?: readonly string[];
  readonly capabilities?: TCaps;
  readonly models?: DotAgentsModelsConfig;
  readonly input: TInputSchema;
  readonly output?: z.ZodType<TOutput>;
  execute(input: z.infer<TInputSchema>, ctx: DotAgentsContext<PickHostCapabilities<TCaps>>): DotAgentsToolExecuteResult<TOutput>;
  toModelOutput?(options: { toolCallId: string; input: z.infer<TInputSchema>; output: TOutput }): unknown;
}

export interface DotAgentsToolExtendOverrides<
  TInputSchema extends z.ZodType,
  TOutput,
  TCaps extends readonly DotAgentsHostCapabilityName[],
  TNextOutput = TOutput,
> {
  readonly name?: string;
  readonly description?: string;
  readonly pack?: string;
  readonly version?: string;
  readonly tags?: readonly string[];
  readonly readOnly?: boolean;
  readonly requiresApproval?: boolean;
  readonly directExpose?: boolean;
  readonly runtime?: DotAgentsToolRuntime;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly env?: readonly string[];
  readonly capabilities?: TCaps;
  readonly models?: DotAgentsModelsConfig;
  execute?: (
    input: z.infer<TInputSchema>,
    ctx: DotAgentsContext<PickHostCapabilities<TCaps>>,
    next: (input: z.infer<TInputSchema>, ctx: DotAgentsContext<PickHostCapabilities<TCaps>>) => Promise<TOutput>,
  ) => DotAgentsToolExecuteResult<TNextOutput>;
  toModelOutput?: (options: { toolCallId: string; input: z.infer<TInputSchema>; output: TNextOutput }) => unknown;
}

export interface DefinedTool<
  TInputSchema extends z.ZodType = z.ZodType,
  TOutput = unknown,
  TCaps extends readonly DotAgentsHostCapabilityName[] = readonly DotAgentsHostCapabilityName[],
> {
  readonly $$type: typeof DOTAGENTS_TOOL_BRAND;
  readonly name: string;
  readonly description: string;
  readonly pack?: string;
  readonly version: string;
  readonly tags: readonly string[];
  readonly readOnly: boolean;
  readonly requiresApproval: boolean;
  readonly directExpose: boolean;
  readonly runtime: DotAgentsToolRuntime;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly env: readonly string[];
  readonly capabilities: TCaps;
  readonly models?: DotAgentsModelsConfig;
  readonly input: TInputSchema;
  readonly output?: z.ZodType<TOutput>;
  readonly execute: (input: z.infer<TInputSchema>, ctx: DotAgentsContext<PickHostCapabilities<TCaps>>) => DotAgentsToolExecuteResult<TOutput>;
  readonly toModelOutput?: (options: { toolCallId: string; input: z.infer<TInputSchema>; output: TOutput }) => unknown;
  readonly parametersJsonSchema: Record<string, unknown>;
  extend<TNextOutput = TOutput, TNextCaps extends readonly DotAgentsHostCapabilityName[] = TCaps>(
    overrides: DotAgentsToolExtendOverrides<TInputSchema, TOutput, TNextCaps, TNextOutput>,
  ): DefinedTool<TInputSchema, TNextOutput, TNextCaps>;
}

// biome-ignore lint/suspicious/noExplicitAny: Heterogeneous tool collections require bivariant erased generics.
export type AnyDefinedTool = DefinedTool<any, any, any>;

export interface DotAgentsToolPackSpec {
  readonly name: string;
  readonly description?: string;
  readonly version?: string;
  readonly icon?: string;
  readonly tags?: readonly string[];
  readonly models?: DotAgentsModelsConfig;
  readonly tools: readonly AnyDefinedTool[];
}

export interface DefinedToolPack {
  readonly $$type: typeof DOTAGENTS_TOOL_PACK_BRAND;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly icon: string;
  readonly tags: readonly string[];
  readonly models?: DotAgentsModelsConfig;
  readonly tools: readonly AnyDefinedTool[];
}

export function toolInputToJsonSchema(schema: z.ZodType): Record<string, unknown> {
  try {
    const converted = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
    const { $schema: _ignored, ...rest } = converted;
    return rest;
  } catch {
    return { type: 'object', properties: {} };
  }
}

function buildDefinedTool<TInputSchema extends z.ZodType, TOutput, TCaps extends readonly DotAgentsHostCapabilityName[]>(
  spec: DotAgentsToolSpec<TInputSchema, TOutput, TCaps>,
): DefinedTool<TInputSchema, TOutput, TCaps> {
  const name = spec.name.trim();
  if (!name) throw new Error('DotAgents tool requires a non-empty name');
  const description = spec.description.trim();
  if (!description) throw new Error(`DotAgents tool "${name}" requires a non-empty description`);
  const capabilities = (spec.capabilities ?? ([] as unknown as TCaps)) as TCaps;
  const runtime: DotAgentsToolRuntime = spec.runtime ?? (capabilities.length > 0 ? 'in-process' : 'sandbox');
  const parametersJsonSchema = toolInputToJsonSchema(spec.input);

  const tool: DefinedTool<TInputSchema, TOutput, TCaps> = {
    $$type: DOTAGENTS_TOOL_BRAND,
    name,
    description,
    pack: spec.pack,
    version: spec.version ?? '1.0.0',
    tags: [...(spec.tags ?? [])],
    readOnly: spec.readOnly ?? false,
    requiresApproval: spec.requiresApproval ?? false,
    directExpose: spec.directExpose ?? false,
    runtime,
    timeoutMs: spec.timeoutMs,
    maxOutputBytes: spec.maxOutputBytes,
    env: [...(spec.env ?? [])],
    capabilities,
    ...(spec.models ? { models: { ...spec.models } } : {}),
    input: spec.input,
    output: spec.output,
    execute: spec.execute,
    toModelOutput: spec.toModelOutput,
    parametersJsonSchema,
    extend<TNextOutput = TOutput, TNextCaps extends readonly DotAgentsHostCapabilityName[] = TCaps>(
      overrides: DotAgentsToolExtendOverrides<TInputSchema, TOutput, TNextCaps, TNextOutput>,
    ): DefinedTool<TInputSchema, TNextOutput, TNextCaps> {
      const nextCaps = (overrides.capabilities ?? (capabilities as unknown as TNextCaps)) as TNextCaps;
      const baseExecute = (input: z.infer<TInputSchema>, ctx: DotAgentsContext<PickHostCapabilities<TNextCaps>>): Promise<TOutput> =>
        Promise.resolve(tool.execute(input, ctx as never) as Promise<TOutput> | TOutput);
      const overrideExecute = overrides.execute;
      return buildDefinedTool<TInputSchema, TNextOutput, TNextCaps>({
        name: overrides.name ?? tool.name,
        description: overrides.description ?? tool.description,
        pack: overrides.pack ?? tool.pack,
        version: overrides.version ?? tool.version,
        tags: overrides.tags ?? tool.tags,
        readOnly: overrides.readOnly ?? tool.readOnly,
        requiresApproval: overrides.requiresApproval ?? tool.requiresApproval,
        directExpose: overrides.directExpose ?? tool.directExpose,
        runtime: overrides.runtime ?? tool.runtime,
        timeoutMs: overrides.timeoutMs ?? tool.timeoutMs,
        maxOutputBytes: overrides.maxOutputBytes ?? tool.maxOutputBytes,
        env: overrides.env ?? tool.env,
        capabilities: nextCaps,
        models: overrides.models ?? tool.models,
        input: tool.input,
        output: tool.output as unknown as z.ZodType<TNextOutput> | undefined,
        toModelOutput: (overrides.toModelOutput ?? tool.toModelOutput) as
          | ((options: { toolCallId: string; input: z.infer<TInputSchema>; output: TNextOutput }) => unknown)
          | undefined,
        execute: overrideExecute
          ? (input, ctx) => overrideExecute(input, ctx, baseExecute)
          : (baseExecute as unknown as (
              input: z.infer<TInputSchema>,
              ctx: DotAgentsContext<PickHostCapabilities<TNextCaps>>,
            ) => DotAgentsToolExecuteResult<TNextOutput>),
      });
    },
  };

  return Object.freeze(tool);
}

/**
 * Defines a strongly-typed, self-contained DotAgents tool.
 */
export function defineTool<TInputSchema extends z.ZodType, TOutput = unknown, const TCaps extends readonly DotAgentsHostCapabilityName[] = readonly []>(
  spec: DotAgentsToolSpec<TInputSchema, TOutput, TCaps>,
): DefinedTool<TInputSchema, TOutput, TCaps> {
  return buildDefinedTool(spec);
}

/**
 * Defines a cohesive pack of DotAgents tools (typically exported from `{pack}/index.ts`).
 */
export function defineToolPack(spec: DotAgentsToolPackSpec): DefinedToolPack {
  const name = spec.name.trim();
  if (!name) throw new Error('DotAgents tool pack requires a non-empty name');
  return Object.freeze({
    $$type: DOTAGENTS_TOOL_PACK_BRAND,
    name,
    description: spec.description ?? '',
    version: spec.version ?? '1.0.0',
    icon: spec.icon ?? 'wrench',
    tags: [...(spec.tags ?? [])],
    ...(spec.models ? { models: { ...spec.models } } : {}),
    tools: [...spec.tools],
  });
}

export function isDefinedTool(value: unknown): value is AnyDefinedTool {
  return Boolean(value && typeof value === 'object' && (value as { $$type?: unknown }).$$type === DOTAGENTS_TOOL_BRAND);
}

export function isDefinedToolPack(value: unknown): value is DefinedToolPack {
  return Boolean(value && typeof value === 'object' && (value as { $$type?: unknown }).$$type === DOTAGENTS_TOOL_PACK_BRAND);
}
