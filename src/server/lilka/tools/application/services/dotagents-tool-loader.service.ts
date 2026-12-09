import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { isAsyncGeneratorFunction } from '@/server/shared/helpers/async-iterable.helper';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecutionScope } from '../../domain/types/tool.types';
import { DotAgentsCapabilityService } from './dotagents-capability.service';
import { DotAgentsScriptRunnerService } from './dotagents-script-runner.service';
import { DotAgentsToolFilesService } from './dotagents-tool-files.service';

type ScriptExecutor = {
  type?: string;
  entrypoint?: string;
  timeoutMs?: number;
  timeout_ms?: number;
  env?: unknown;
  capabilities?: unknown;
  direct?: boolean;
};

type DotAgentsDefinition = {
  kind?: string;
  name?: string;
  description?: string;
  pack?: string;
  group?: string;
  read_only?: boolean;
  parameters?: Record<string, unknown>;
  input_schema?: Record<string, unknown>;
  executor?: ScriptExecutor;
};

type ScopedScriptTool = {
  slug: string;
  packSlug: string | null;
  scope: string;
  scopeRoot: string;
  definition: Record<string, unknown>;
  sourceFiles?: Record<string, string>;
};

const definitionOf = (tool: ScopedScriptTool): DotAgentsDefinition => tool.definition as DotAgentsDefinition;
const nameOf = (tool: ScopedScriptTool): string => String(definitionOf(tool).name ?? tool.slug);
const isScriptTool = (tool: ScopedScriptTool): boolean => definitionOf(tool).kind === 'script';
const groupOf = (tool: ScopedScriptTool, definition: DotAgentsDefinition): string =>
  String(definition.pack ?? definition.group ?? tool.packSlug ?? 'custom_tools');
const schemaOf = (definition: DotAgentsDefinition): ToolDefinition['parametersSchema'] =>
  (definition.parameters ?? definition.input_schema ?? { type: 'object', properties: {} }) as ToolDefinition['parametersSchema'];

/**
 * Registers user-scope DotAgents script tools (`kind: script`) into the runtime
 * registry, so `.agents/tools/*.ts` are real callable tools. A native tool with
 * the same name wins until its pack is migrated.
 */
@Injectable()
export class DotAgentsToolLoaderService {
  constructor(
    @InjectPinoLogger(DotAgentsToolLoaderService.name) private readonly logger: PinoLogger,
    private readonly files: DotAgentsToolFilesService,
    private readonly runner: DotAgentsScriptRunnerService,
    private readonly registry: ToolRegistryContract,
    private readonly capabilities: DotAgentsCapabilityService,
  ) {}

  async loadUserScriptTools(): Promise<{ loaded: string[]; skipped: string[] }> {
    const loaded: string[] = [];
    const skipped: string[] = [];
    for (const tool of await this.listTools()) {
      if (!isScriptTool(tool)) continue;
      const name = nameOf(tool);
      const definition = await this.toToolDefinition(tool);
      if (!definition || this.registry.get(name)) {
        skipped.push(name);
        continue;
      }
      this.registry.register(name, definition);
      loaded.push(name);
    }
    if (loaded.length > 0) this.logger.info(`Loaded DotAgents script tools: ${loaded.join(', ')}`);
    return { loaded, skipped };
  }

  private async listTools(): Promise<ScopedScriptTool[]> {
    try {
      return (await this.files.list(null)).tools;
    } catch (error) {
      this.logger.warn(`Could not read DotAgents tools: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  private async toToolDefinition(tool: ScopedScriptTool): Promise<ToolDefinition | null> {
    const definition = definitionOf(tool);
    const entrypoint = definition.executor?.entrypoint;
    if (!entrypoint) {
      this.logger.warn(`DotAgents tool ${nameOf(tool)} has no entrypoint; keeping its YAML only`);
      return null;
    }
    const base = {
      name: nameOf(tool),
      description: definition.description ?? nameOf(tool),
      group: groupOf(tool, definition),
      parametersSchema: schemaOf(definition),
      readOnly: definition.read_only,
      dotAgentsManaged: true,
      ...(definition.executor?.direct === true ? { directExpose: true } : {}),
    };
    if (definition.executor?.type === 'bridge') {
      const bridge = await this.bridgeModule(tool, entrypoint);
      return { ...base, execute: bridge.execute, ...(bridge.toModelOutput ? { toModelOutput: bridge.toModelOutput } : {}) };
    }
    const files = tool.sourceFiles;
    if (!files?.[entrypoint]) {
      this.logger.warn(`DotAgents tool ${nameOf(tool)} has no entrypoint source; keeping its YAML only`);
      return null;
    }
    return { ...base, execute: this.executorFor(tool, entrypoint, files) };
  }

  /**
   * Bridge tools run in-process against the declared capability surface. The
   * TS file receives `(input, context)` where `context.lilka` exposes only the
   * capabilities listed in the YAML executor.
   */
  private async bridgeModule(
    tool: ScopedScriptTool,
    entrypoint: string,
  ): Promise<{ execute: NonNullable<ToolDefinition['execute']>; toModelOutput?: NonNullable<ToolDefinition['toModelOutput']> }> {
    const path = join(tool.scopeRoot, DOTAGENTS_LAYOUT.toolsDir, tool.packSlug ?? '', entrypoint);
    const module = (await import(pathToFileURL(path).href)) as { default?: unknown; execute?: unknown; toModelOutput?: unknown };
    const run = typeof module.default === 'function' ? module.default : typeof module.execute === 'function' ? module.execute : null;
    if (!run) throw new Error(`DotAgents bridge tool ${nameOf(tool)} must export default or execute`);
    const declared = definitionOf(tool).executor?.capabilities;
    const capabilities = Array.isArray(declared) ? declared.filter((entry): entry is string => typeof entry === 'string') : [];
    const execute = (args: unknown, optionsOrSignal?: unknown, scope?: ToolExecutionScope) => {
      const { abortSignal, toolCallId } = normalizeCallOptions(optionsOrSignal);
      const context = this.contextFor(tool, capabilities, scope, abortSignal, toolCallId);
      if (isAsyncGeneratorFunction(run)) {
        const generator = run as (input: unknown, context: unknown) => AsyncGenerator<unknown>;
        return (async function* () {
          yield* generator(args, await context);
        })();
      }
      return context.then((resolved) => (run as (input: unknown, context: unknown) => unknown)(args, resolved));
    };
    return {
      execute: execute as NonNullable<ToolDefinition['execute']>,
      ...(isAsyncGeneratorFunction(run) ? { streaming: true } : {}),
      ...(typeof module.toModelOutput === 'function' ? { toModelOutput: module.toModelOutput as NonNullable<ToolDefinition['toModelOutput']> } : {}),
    };
  }

  private async contextFor(
    tool: ScopedScriptTool,
    capabilities: string[],
    scope: ToolExecutionScope | undefined,
    abortSignal?: AbortSignal,
    toolCallId?: string,
  ): Promise<Record<string, unknown>> {
    return {
      projectId: scope?.projectId ?? null,
      agentId: scope?.agentId ?? null,
      conversationId: scope?.conversationId ?? null,
      taskId: scope?.taskId ?? null,
      memoryPrincipal: scope?.memoryPrincipal ?? null,
      projectRoot: await this.files.projectWorkspaceRoot(scope?.projectId ?? null),
      agentsRoot: tool.scopeRoot,
      ...(abortSignal ? { abortSignal } : {}),
      ...(toolCallId ? { toolCallId } : {}),
      lilka: this.capabilities.build(capabilities, scope),
    };
  }

  private executorFor(tool: ScopedScriptTool, entrypoint: string, files: Record<string, string>): NonNullable<ToolDefinition['execute']> {
    const executor = definitionOf(tool).executor;
    const timeoutMs = executor?.timeoutMs ?? executor?.timeout_ms;
    const env = Array.isArray(executor?.env) ? executor.env.filter((key): key is string => typeof key === 'string') : undefined;
    return async (args, abortSignal, scope) =>
      this.runner.execute({
        files,
        entrypoint,
        args,
        context: {
          scope: tool.scope,
          agentsRoot: tool.scopeRoot,
          projectId: scope?.projectId ?? null,
          conversationId: scope?.conversationId ?? null,
          taskId: scope?.taskId ?? null,
          memoryPrincipal: scope?.memoryPrincipal ?? null,
          projectRoot: await this.files.projectWorkspaceRoot(scope?.projectId ?? null),
        },
        timeoutMs,
        env,
        abortSignal,
      });
  }
}

/**
 * Bridge tools may be called by the SDK directly (second argument is the call
 * options) or through the discovery proxy (second argument is the turn's
 * AbortSignal). Normalize both without widening the tool contract.
 */
function normalizeCallOptions(value: unknown): { abortSignal?: AbortSignal; toolCallId?: string } {
  if (value instanceof AbortSignal) return { abortSignal: value };
  if (value && typeof value === 'object') {
    const record = value as { abortSignal?: unknown; toolCallId?: unknown };
    return {
      abortSignal: record.abortSignal instanceof AbortSignal ? record.abortSignal : undefined,
      toolCallId: typeof record.toolCallId === 'string' ? record.toolCallId : undefined,
    };
  }
  return {};
}
