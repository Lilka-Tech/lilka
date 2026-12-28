import { HttpException, Injectable } from '@nestjs/common';
import type Ajv from 'ajv';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import { summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import type { AttachedSkillMetadata, SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import { isStreamInterceptedToolName } from '@/server/shared/types/message-generation.type';
import { McpToolClientContract, type McpToolDescriptor } from '../contracts/mcp-tool-client.contract';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolSearchResult as SearchResult, ToolDefinition, ToolParametersSchema } from '../types/tool.types';
import { MCP_TOOL_GROUP, WORK_BROWSER_TOOL_GROUP } from '../types/tool.types';
import { RuntimeCatalogPolicy } from './runtime-catalog-policy.service';
import {
  listToolsCatalog,
  renderCompactTypeScriptSignature,
  type SearchableToolCandidate,
  searchToolCatalog,
  suggestSimilarTools,
  type ToolListOptions,
  type ToolListOutcome,
  type ToolSearchOptions,
  type ToolSearchOutcome,
} from './tool-search.engine';

export type { ToolGroupSummary, ToolSearchFormat, ToolSearchResult as SearchResult } from '../types/tool.types';
export type {
  ToolListGroupsOutcome,
  ToolListGroupToolsOutcome,
  ToolListOptions,
  ToolListOutcome,
  ToolSearchMatchMode,
  ToolSearchMode,
  ToolSearchOptions,
  ToolSearchOutcome,
} from './tool-search.engine';

type AjvConstructor = new (options?: import('ajv').Options) => Ajv;
const loadAjv = lazyModule(async () => (await import('ajv')).default as unknown as AjvConstructor);
const loadAjv2020 = lazyModule(async () => (await import('ajv/dist/2020.js')).default as unknown as AjvConstructor);

export type ToolDiscoveryExecuteContext = {
  executionScope?: import('@/server/lilka/tools/domain/types/tool.types').ToolExecutionScope;
  attachedSkills?: AttachedSkillMetadata[];
  subagentDiscovery?: SubagentDiscoveryContext;
  customTools?: Map<string, ToolDefinition>;
  /** MCP servers attached to the agent; their tools are part of the same discovery catalog. */
  permittedMcpNames?: string[];
};

const LIST_ALL_QUERIES = new Set(['', '*', '.*']);

type ExtractedErrorInfo = {
  message: string;
  errorCode?: string;
  extraDetails?: Record<string, unknown>;
};

function extractHttpExceptionResponse(error: unknown): unknown {
  if (error instanceof HttpException) return error.getResponse();
  if (error && typeof error === 'object' && 'getResponse' in error && typeof (error as { getResponse?: unknown }).getResponse === 'function') {
    return (error as { getResponse: () => unknown }).getResponse();
  }
  return undefined;
}

function formatResponseMessage(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (!Array.isArray(value)) return null;
  const parts = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return parts.length > 0 ? parts.join('; ') : null;
}

function extractErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function extractRecordErrorInfo(record: Record<string, unknown>, fallback: string): ExtractedErrorInfo {
  const message = formatResponseMessage(record.message) ?? formatResponseMessage(record.error) ?? fallback;
  const errorCode = typeof record.code === 'string' ? record.code : undefined;
  const { message: _m, statusCode: _s, error: _e, ...rest } = record;
  return { message, errorCode, ...(Object.keys(rest).length > 0 ? { extraDetails: rest } : {}) };
}

function extractErrorInfo(error: unknown): ExtractedErrorInfo {
  const fallback = error instanceof Error ? error.message : String(error);
  const response = extractHttpExceptionResponse(error);
  if (typeof response === 'string' && response.trim()) return { message: response.trim() };
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    return extractRecordErrorInfo(response as Record<string, unknown>, fallback);
  }
  return { message: fallback, errorCode: extractErrorCode(error) };
}

function parseSearchQueryTerms(query: string): string[] {
  const normalized = query.trim().toLowerCase();
  return LIST_ALL_QUERIES.has(normalized) ? [] : normalized.split(/\s+/).filter(Boolean);
}

function shouldLimitListSkillsToAttached(
  name: string,
  args: Record<string, unknown>,
  permissions: readonly string[],
  context: ToolDiscoveryExecuteContext | undefined,
  hasExecutableLister: boolean,
): boolean {
  if (name !== 'list_skills' || !Array.isArray(context?.attachedSkills)) return false;
  if (args.scope === 'workspace' || args.includeAll === true) return false;
  if (args.scope === 'attached') return true;
  // Agents permitted to author agents or attach skills (e.g. lilkagent crafting Line agents)
  // should see installed workspace/system skills (including station skills) on list_skills({}).
  const canDiscoverCatalogSkills = permissions.includes('create_agent') || permissions.includes('attach_skill_to_agent');
  return !(canDiscoverCatalogSkills && hasExecutableLister);
}

@Injectable()
export class ToolDiscoveryService {
  private ajv?: Ajv;
  private ajv2020?: Ajv;
  private readonly validatorCache = new WeakMap<object, import('ajv').ValidateFunction>();
  private readonly skillAccessToolNames = ['search_skills', 'read_skill', 'execute_skill_script'];

  constructor(
    @InjectPinoLogger(ToolDiscoveryService.name)
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly mcpToolClient: McpToolClientContract,
  ) {}

  async listCatalog(permissions: string[], context?: ToolDiscoveryExecuteContext, options?: ToolListOptions): Promise<ToolListOutcome> {
    this.logger.debug(`input=group="${options?.group ?? ''}", query="${options?.query ?? ''}", permissions=${permissions.length}`);
    const candidates = await this.collectPermittedCandidates(permissions, context);
    const outcome = listToolsCatalog(candidates, options);
    this.logger.debug(`completed`);
    return outcome;
  }

  async search(
    query: string,
    includeSchema: boolean,
    permissions: string[],
    context?: ToolDiscoveryExecuteContext,
    options?: ToolSearchOptions,
  ): Promise<SearchResult[]> {
    const outcome = await this.searchWithMeta(query, includeSchema, permissions, context, options);
    return outcome.tools;
  }

  async searchWithMeta(
    query: string,
    includeSchema: boolean,
    permissions: string[],
    context?: ToolDiscoveryExecuteContext,
    options?: ToolSearchOptions,
  ): Promise<ToolSearchOutcome> {
    this.logger.debug(`input=query="${query}", includeSchema=${includeSchema}, permissions=${permissions.length}`);
    const candidates = await this.collectPermittedCandidates(permissions, context);
    const outcome = searchToolCatalog(candidates, query, { ...options, includeSchema: options?.includeSchema ?? includeSchema });
    this.logger.debug(`completed`);
    return outcome;
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    permissions: string[],
    abortSignal?: AbortSignal,
    permittedSkillRefs: string[] = [],
    context?: ToolDiscoveryExecuteContext,
  ): Promise<unknown> {
    this.logger.debug(`input=name="${name}", args=${summarizeToolArgs(args)}, permissions=${permissions.length}`);
    const tool = context?.customTools?.get(name) ?? this.resolve(name);
    // A stream-intercepted verb keeps the native interceptor only while no
    // DotAgents bridge provides a real executor for it.
    if (isStreamInterceptedToolName(name) && !tool?.execute) {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return structuredToolError('TOOL_PERMISSION_DENIED', `Permission denied for tool "${name}"`);
      }
      if (!context?.subagentDiscovery) {
        this.logger.debug(`completed`);
        return structuredToolError('SUBAGENT_CONTEXT_REQUIRED', `Subagent tool "${name}" requires discovery execution context`);
      }
      try {
        const result = await context.subagentDiscovery.executeSubagent(name, args);
        this.logger.debug(`completed`);
        return result;
      } catch (err) {
        const info = extractErrorInfo(err);
        this.logger.debug(`completed`);
        return this.toToolFailure(name, `Execution error: ${info.message}`, err);
      }
    }

    if (name === 'search_skills') {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return structuredToolError('TOOL_PERMISSION_DENIED', `Permission denied for tool "${name}"`);
      }
      if (!context?.attachedSkills?.length) {
        this.logger.debug(`completed`);
        return structuredToolError('SKILLS_NOT_ATTACHED', 'No skills are attached to this agent');
      }
      const result = this.searchAttachedSkills(String(args.query ?? ''), context.attachedSkills);
      this.logger.debug(`completed`);
      return result;
    }

    const hasExecutableWorkspaceLister = Boolean(tool && tool.group !== MCP_TOOL_GROUP && (this.workspaceDispatcher.has(name) || tool.execute));
    if (shouldLimitListSkillsToAttached(name, args, permissions, context, hasExecutableWorkspaceLister)) {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return structuredToolError('TOOL_PERMISSION_DENIED', `Permission denied for tool "${name}"`);
      }
      const result = this.formatAttachedSkills(context!.attachedSkills!);
      this.logger.debug(`completed`);
      return result;
    }

    if (tool && tool.group !== MCP_TOOL_GROUP) {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return structuredToolError('TOOL_PERMISSION_DENIED', `Permission denied for tool "${name}"`);
      }

      const effectiveArgs = this.normalizeKnownToolArgs(name, args);

      // DB custom runtimes validate the approved revision and record rejected attempts.
      // Rejecting here would omit that revision's execution trace.
      // DotAgents `.agents/tools/` definitions (`dotAgentsManaged`) and agency runtime tools
      // are validated here just like global DotAgents tools in the registry.
      if (!context?.customTools?.has(name) || tool.dotAgentsManaged === true || tool.group === 'agency-runtime') {
        const validation = await this.validate(tool.parametersSchema, stripInternalScopeArgs(effectiveArgs));
        if (!validation.valid) {
          this.logger.debug(`completed`);
          return this.buildValidationError(name, tool.parametersSchema, validation.message);
        }
      }

      if (this.isSkillAccessTool(name) && permittedSkillRefs.length === 0) {
        this.logger.debug(`completed`);
        return structuredToolError('SKILL_PERMISSION_DENIED', `Permission denied for skill tool "${name}"`);
      }

      if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(effectiveArgs.ref, permittedSkillRefs)) {
        this.logger.debug(`completed`);
        return this.buildSkillPermissionDeniedError(effectiveArgs.ref, permittedSkillRefs, context?.attachedSkills);
      }

      try {
        let result: unknown;
        if (context?.customTools?.has(name) && tool.execute) {
          const executionArgs = { ...effectiveArgs };
          if (tool.group === WORK_BROWSER_TOOL_GROUP) delete executionArgs.__activeProjectId;
          result = await tool.execute(executionArgs, abortSignal, context?.executionScope);
        } else if (this.workspaceDispatcher.has(name)) {
          result = await this.workspaceDispatcher.execute(name, effectiveArgs, abortSignal, context?.executionScope);
        } else if (tool.execute) {
          // Browser ownership comes from the captured execution scope, never
          // hidden arguments supplied through the discovery proxy.
          const executionArgs = { ...effectiveArgs };
          if (tool.group === WORK_BROWSER_TOOL_GROUP) delete executionArgs.__activeProjectId;
          result = await tool.execute(executionArgs, abortSignal, context?.executionScope);
        } else {
          result = structuredToolError('TOOL_UNAVAILABLE', `Tool "${name}" has no execute handler`);
        }
        this.logger.debug(`completed`);
        return result;
      } catch (err) {
        const info = extractErrorInfo(err);
        this.logger.debug(`completed`);
        return this.toToolFailure(name, `Execution error: ${info.message}`, err);
      }
    }

    // MCP tools live in the same discovery catalog as native tools. They never
    // flow through the registry permission because their authorization is the
    // attached MCP server list, revalidated here for every call.
    const mcpTool = await this.resolvePermittedMcpTool(name, context?.permittedMcpNames ?? []);
    if (mcpTool) {
      const result = await this.runMcpTool(mcpTool, args, abortSignal);
      this.logger.debug(`completed`);
      return result;
    }

    if (tool) {
      this.logger.debug(`completed`);
      return structuredToolError('MCP_TOOL_UNAVAILABLE', `MCP tool "${name}" is not available from the attached MCP servers`);
    }

    const result = await this.buildUnknownToolError(name, permissions, context);
    this.logger.debug(`completed`);
    return result;
  }

  async findMcp(query: string, includeSchema: boolean, permittedMcpNames: string[]): Promise<SearchResult[]> {
    this.logger.debug(`input=query="${query}", includeSchema=${includeSchema}, permittedMcpNames=${permittedMcpNames.length}`);
    const allTools = await this.listPermittedMcpTools(permittedMcpNames);
    const candidates = allTools.map((tool) => this.toMcpCandidate(tool, permittedMcpNames));
    const cleanedQuery = query.replace(/https?:\/\/\S+/gi, ' ').trim();
    const outcome = searchToolCatalog(candidates, cleanedQuery, { includeSchema });
    this.logger.debug(`completed`);
    return outcome.tools;
  }

  async executeMcp(name: string, args: Record<string, unknown>, permittedMcpNames: string[], abortSignal?: AbortSignal): Promise<unknown> {
    this.logger.debug(`input=name="${name}", args=${summarizeToolArgs(args)}, permittedMcpNames=${permittedMcpNames.length}`);
    const tool = await this.resolvePermittedMcpTool(name, permittedMcpNames);
    if (!tool) {
      this.logger.debug(`completed`);
      return structuredToolError('MCP_TOOL_NOT_FOUND', `MCP tool "${name}" not found`);
    }
    const result = await this.runMcpTool(tool, args, abortSignal);
    this.logger.debug(`completed`);
    return result;
  }

  private resolve(name: string): ToolDefinition | null {
    if (this.workspaceDispatcher.has(name)) {
      return this.workspaceDispatcher.getSchema(name);
    }
    return this.toolRegistry.get(name) ?? null;
  }

  /** True when the catalog has a real executor for `name` (a DotAgents bridge, for example). */
  hasExecutableTool(name: string): boolean {
    return Boolean(this.resolve(name)?.execute);
  }

  /** Registered definition for `name`, including workspace-dispatched tools. */
  getDefinition(name: string): ToolDefinition | null {
    return this.resolve(name);
  }

  private isSkillAccessTool(name: string): boolean {
    return this.skillAccessToolNames.includes(name);
  }

  private requiresSkillRef(name: string): boolean {
    return name === 'read_skill' || name === 'execute_skill_script';
  }

  private normalizeKnownToolArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
    if (name === 'post_task_comment') {
      if (typeof args.body === 'string' && args.body.trim()) return args;
      const alias = [args.comment, args.content, args.text, args.message].find(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      );
      if (!alias) return args;
      const { comment: _comment, content: _content, text: _text, message: _message, ...rest } = args;
      return { ...rest, body: alias.trim() };
    }
    return this.normalizeSkillToolArgs(name, args);
  }

  private normalizeSkillToolArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
    if (!this.requiresSkillRef(name)) return args;
    if (typeof args.ref === 'string' && args.ref.trim()) return args;
    const alias = [args.name, args.skill, args.id].find((value): value is string => typeof value === 'string' && value.trim().length > 0);
    if (!alias) return args;
    const { name: _name, skill: _skill, id: _id, ...rest } = args;
    return { ...rest, ref: alias.trim() };
  }

  private buildSkillPermissionDeniedError(
    ref: unknown,
    permittedSkillRefs: string[],
    attachedSkills?: AttachedSkillMetadata[],
  ): { success: false; isError: true; code: string; error: string } {
    const names = attachedSkills?.length ? attachedSkills.map((skill) => skill.name) : permittedSkillRefs;
    const uniqueNames = [...new Set(names.filter(Boolean))];
    const hint = uniqueNames.length > 0 ? `. Permitted skills: ${uniqueNames.join(', ')}` : '';
    return structuredToolError('SKILL_PERMISSION_DENIED', `Permission denied for skill "${String(ref ?? '')}"${hint}`);
  }

  private isSkillRefPermitted(ref: unknown, permittedSkillRefs: string[]): boolean {
    if (typeof ref !== 'string') return false;
    const normalizedRef = this.normalizeSkillRef(ref);
    return permittedSkillRefs.some((item) => {
      const normalizedItem = this.normalizeSkillRef(item);
      return normalizedRef === normalizedItem || normalizedRef.endsWith(`:${normalizedItem}`);
    });
  }

  private normalizeSkillRef(ref: string): string {
    return ref.trim().toLowerCase();
  }

  private async resolveAjvInstance(schema: ToolParametersSchema): Promise<Ajv> {
    if (String(schema.$schema ?? '').includes('2020-12')) {
      if (!this.ajv2020) this.ajv2020 = new (await loadAjv2020())({ allErrors: true, strict: false, validateFormats: false });
      return this.ajv2020;
    }
    if (!this.ajv) this.ajv = new (await loadAjv())({ allErrors: true, strict: false, validateFormats: false });
    return this.ajv;
  }

  private buildValidationError(name: string, schema: ToolParametersSchema | undefined, message?: string) {
    const expectedSignature = renderCompactTypeScriptSignature(name, schema);
    return {
      success: false,
      isError: true,
      code: 'TOOL_VALIDATION_ERROR',
      error: `Validation error: ${message}`,
      expectedSignature,
      nextStep: `Fix the arguments to match \`${expectedSignature}\` and retry.`,
    };
  }

  private async getOrCompileValidator(schema: ToolParametersSchema): Promise<{ validator?: import('ajv').ValidateFunction; errorMessage?: string }> {
    const cached = this.validatorCache.get(schema);
    if (cached) return { validator: cached };

    const ajv = await this.resolveAjvInstance(schema);
    try {
      if (typeof schema.$id === 'string') {
        ajv.removeSchema(schema.$id);
      }
      const compiled = ajv.compile(schema);
      this.validatorCache.set(schema, compiled);
      return { validator: compiled };
    } catch (error) {
      this.logger.error({ error }, 'Invalid registered tool schema');
      return { errorMessage: 'Registered tool schema is invalid. Review the tool definition before retrying.' };
    }
  }

  private async validate(schema: ToolParametersSchema, args: Record<string, unknown>): Promise<{ valid: boolean; message?: string }> {
    if (!schema) {
      return { valid: true };
    }
    const { validator, errorMessage } = await this.getOrCompileValidator(schema);
    if (!validator) {
      return { valid: false, message: errorMessage };
    }
    if (!validator(args)) {
      const messages = (validator.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('; ');
      return { valid: false, message: messages };
    }
    return { valid: true };
  }

  private classifyFailureCode(normalized: string, errorCode?: string): 'TOOL_PERMISSION_DENIED' | 'TOOL_NOT_FOUND' | 'TOOL_EXECUTION_ERROR' {
    if (normalized.includes('permission') || normalized.includes('denied')) return 'TOOL_PERMISSION_DENIED';
    if (errorCode === 'ENOENT' || normalized.includes('not found') || normalized.includes('enoent') || normalized.includes('no such file')) {
      return 'TOOL_NOT_FOUND';
    }
    return 'TOOL_EXECUTION_ERROR';
  }

  private toToolFailure(name: string, errorMessage: string, originalError: unknown): Record<string, unknown> {
    const info = extractErrorInfo(originalError);
    const normalized = `${errorMessage} ${info.message}`.toLowerCase();
    const code = this.classifyFailureCode(normalized, info.errorCode);
    const cause =
      code === 'TOOL_PERMISSION_DENIED'
        ? 'The agent does not have permission or configuration required for this tool action.'
        : code === 'TOOL_NOT_FOUND'
          ? 'The tool input references a resource that is not present in the current workspace or runtime.'
          : 'The tool failed while processing the request.';
    const rawOriginal = originalError instanceof Error ? originalError.message : String(originalError);
    const stripped = errorMessage.replace(/^Execution error:\s*/i, '');
    const details: Record<string, unknown> = { tool: name, ...(info.extraDetails ?? {}) };
    if (rawOriginal && rawOriginal !== errorMessage && rawOriginal !== stripped && rawOriginal !== info.message) {
      details.originalError = rawOriginal;
    }
    return {
      success: false,
      isError: true,
      error: errorMessage,
      code,
      cause,
      nextStep: `Review the input and configuration for ${name}, then retry with corrected arguments.`,
      details,
    };
  }

  private getAllPermittedTools(permissions: string[]): ToolDefinition[] {
    const tools: ToolDefinition[] = [];
    const seen = new Set<string>();
    const permSet = new Set(permissions);

    for (const tool of this.toolRegistry.values()) {
      if (RuntimeCatalogPolicy.isRuntimeCatalogTool(tool)) continue;
      if (tool.group !== 'mcp' && permSet.has(tool.name) && !seen.has(tool.name)) {
        tools.push(tool);
        seen.add(tool.name);
      }
    }

    for (const tool of this.workspaceDispatcher.listAll()) {
      if (permSet.has(tool.name) && !seen.has(tool.name)) {
        tools.push(tool);
        seen.add(tool.name);
      }
    }

    return tools;
  }

  private searchAttachedSkills(query: string, attachedSkills: AttachedSkillMetadata[]): Array<Record<string, unknown>> {
    const terms = parseSearchQueryTerms(query);
    const matches =
      terms.length === 0
        ? attachedSkills
        : attachedSkills.filter((skill) => {
            const name = skill.name.toLowerCase();
            const description = skill.description.toLowerCase();
            return terms.every((term) => name.includes(term) || description.includes(term));
          });

    return matches.map((skill) => ({
      ref: skill.id,
      id: skill.id,
      name: skill.name,
      description: skill.description,
      files: (skill.files ?? []).map((file) => file.path),
    }));
  }

  private formatAttachedSkills(attachedSkills: AttachedSkillMetadata[]): Array<Record<string, unknown>> {
    return attachedSkills.map((skill) => ({
      ref: skill.id,
      id: skill.id,
      name: skill.name,
      description: skill.description,
      groupId: null,
      groupName: null,
    }));
  }

  private async listPermittedMcpTools(permittedMcpNames: string[]): Promise<McpToolDescriptor[]> {
    if (permittedMcpNames.length === 0) return [];
    try {
      return await this.mcpToolClient.listTools(permittedMcpNames);
    } catch (err) {
      // MCP catalog failures must not take native tool discovery down with them.
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Unable to list MCP tools for ${permittedMcpNames.length} attached server(s): ${message}`);
      return [];
    }
  }

  private async resolvePermittedMcpTool(name: string, permittedMcpNames: string[]): Promise<McpToolDescriptor | null> {
    const tools = await this.listPermittedMcpTools(permittedMcpNames);
    const tool = this.resolveMcpTool(name, tools);
    return tool && this.isMcpToolPermitted(tool, permittedMcpNames) ? tool : null;
  }

  private async runMcpTool(tool: McpToolDescriptor, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    const validation = await this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      return this.buildValidationError(tool.name, tool.parametersSchema, validation.message);
    }
    // The descriptor carries the owning server, so equal source names on
    // different servers cannot be routed to the wrong MCP.
    return this.mcpToolClient.executeTool(tool.name, args, abortSignal, tool.mcpId);
  }

  private resolveMcpTool(name: string, tools: McpToolDescriptor[]): McpToolDescriptor | null {
    const exact = tools.find((tool) => tool.name === name);
    if (exact) return exact;

    const suffixMatches = tools.filter((tool) => tool.name.endsWith(`_${name}`));
    if (suffixMatches.length === 1) return suffixMatches[0];
    return null;
  }

  private isMcpToolPermitted(tool: McpToolDescriptor, permittedMcpNames: string[]): boolean {
    if (permittedMcpNames.length === 0) return false;

    const normalizedNames = permittedMcpNames.map((name) => this.normalizeMcpName(name));
    return normalizedNames.some((name) => tool.name.startsWith(`${name}_`));
  }

  private async buildUnknownToolError(
    name: string,
    permissions: string[],
    context?: ToolDiscoveryExecuteContext,
  ): Promise<{ success: false; isError: true; code: string; error: string; similarTools?: string[] }> {
    const candidates = await this.collectPermittedCandidates(permissions, context);
    const similarTools = suggestSimilarTools(candidates, name, 5);
    return similarTools.length > 0
      ? { ...structuredToolError('TOOL_NOT_FOUND', `Tool "${name}" not found`), similarTools }
      : structuredToolError('TOOL_NOT_FOUND', `Tool "${name}" not found`);
  }

  private async collectPermittedCandidates(permissions: string[], context?: ToolDiscoveryExecuteContext): Promise<SearchableToolCandidate[]> {
    const custom = context?.customTools ?? new Map<string, ToolDefinition>();
    const dedupedNative = new Map<string, ToolDefinition>();
    for (const tool of this.getAllPermittedTools(permissions)) {
      dedupedNative.set(tool.name, tool);
    }
    for (const name of permissions) {
      const override = custom.get(name);
      if (override) dedupedNative.set(override.name, override);
    }

    const nativeTools = [...dedupedNative.values()];
    const nativeNames = new Set(nativeTools.map((tool) => tool.name));
    const permittedMcpNames = context?.permittedMcpNames ?? [];
    const mcpTools = (await this.listPermittedMcpTools(permittedMcpNames)).filter((tool) => {
      if (!nativeNames.has(tool.name)) return true;
      this.logger.warn(`MCP tool "${tool.name}" is shadowed by a permitted native tool with the same name`);
      return false;
    });

    return [...nativeTools.map((tool) => this.toNativeCandidate(tool)), ...mcpTools.map((tool) => this.toMcpCandidate(tool, permittedMcpNames))];
  }

  private toNativeCandidate(tool: ToolDefinition): SearchableToolCandidate {
    return {
      name: tool.name,
      description: tool.description,
      group: tool.group,
      parametersSchema: tool.parametersSchema,
      ...(tool.tags?.length ? { tags: tool.tags } : {}),
      ...(tool.aliases?.length ? { aliases: tool.aliases } : {}),
    };
  }

  private toMcpCandidate(tool: McpToolDescriptor, permittedMcpNames: string[]): SearchableToolCandidate {
    const mcpServer = this.resolveMcpServerName(tool, permittedMcpNames);
    return {
      name: tool.name,
      description: tool.description,
      group: MCP_TOOL_GROUP,
      parametersSchema: tool.parametersSchema,
      ...(mcpServer ? { mcpServer } : {}),
      ...(tool.sourceName ? { sourceName: tool.sourceName } : {}),
    };
  }

  private resolveMcpServerName(tool: McpToolDescriptor, permittedMcpNames: string[]): string | undefined {
    const tagged = (tool as { mcpName?: unknown }).mcpName;
    if (typeof tagged === 'string' && tagged.trim()) return tagged.trim();

    let bestMatch: string | undefined;
    for (const serverName of permittedMcpNames) {
      const normalized = this.normalizeMcpName(serverName);
      if (tool.name.startsWith(`${normalized}_`) && (!bestMatch || serverName.length > bestMatch.length)) {
        bestMatch = serverName;
      }
    }
    return bestMatch;
  }

  private normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }
}

const INTERNAL_SCOPE_ARG_KEYS = new Set(['__activeProjectId', '__activeAgentId', '__activeConversationId', '__activeTaskId', '__activeMemoryPrincipal']);

function structuredToolError(code: string, error: string): { success: false; isError: true; code: string; error: string } {
  return { success: false, isError: true, code, error };
}

function stripInternalScopeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (!INTERNAL_SCOPE_ARG_KEYS.has(key)) cleaned[key] = value;
  }
  return cleaned;
}
