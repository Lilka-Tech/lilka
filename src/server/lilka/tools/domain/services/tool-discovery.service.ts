import { Injectable } from '@nestjs/common';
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

export type { ToolSearchResult as SearchResult } from '../types/tool.types';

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

@Injectable()
export class ToolDiscoveryService {
  private ajv?: Ajv;
  private ajv2020?: Ajv;
  private readonly validatorCache = new Map<string, import('ajv').ValidateFunction>();
  private readonly skillAccessToolNames = ['search_skills', 'read_skill', 'execute_skill_script'];

  constructor(
    @InjectPinoLogger(ToolDiscoveryService.name)
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly mcpToolClient: McpToolClientContract,
  ) {}

  async search(query: string, includeSchema: boolean, permissions: string[], context?: ToolDiscoveryExecuteContext): Promise<SearchResult[]> {
    this.logger.debug(`input=query="${query}", includeSchema=${includeSchema}, permissions=${permissions.length}`);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const mcpTerms = this.extractMcpSearchTerms(query);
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
    const mcpTools = (await this.listPermittedMcpTools(context?.permittedMcpNames ?? [])).filter((tool) => {
      if (!nativeNames.has(tool.name)) return true;
      this.logger.warn(`MCP tool "${tool.name}" is shadowed by a permitted native tool with the same name`);
      return false;
    });

    const candidates: Array<{ tool: SearchResult; score: number }> = [
      ...nativeTools.map((tool) => ({
        tool: { name: tool.name, description: tool.description, ...(includeSchema ? { parameters: tool.parametersSchema } : {}) },
        score: terms.length > 0 ? this.scoreMatch(tool, terms) : 0,
      })),
      ...mcpTools.map((tool) => ({
        tool: { name: tool.name, description: tool.description, ...(includeSchema ? { parameters: tool.parametersSchema } : {}) },
        // A query made only of MCP noise words (e.g. "mcp server") still surfaces the
        // attached MCP catalog instead of returning nothing.
        score: mcpTerms.length > 0 ? this.scoreMcpToolMatch(tool, mcpTerms) : terms.length > 0 ? 1 : 0,
      })),
    ];

    const matched =
      terms.length === 0 ? candidates : candidates.filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));

    const result = matched.map(({ tool }) => tool);
    this.logger.debug(`completed`);
    return result;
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
        return { error: `Permission denied for tool "${name}"` };
      }
      if (!context?.subagentDiscovery) {
        this.logger.debug(`completed`);
        return { error: `Subagent tool "${name}" requires discovery execution context` };
      }
      try {
        const result = await context.subagentDiscovery.executeSubagent(name, args);
        this.logger.debug(`completed`);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.debug(`completed`);
        return this.toToolFailure(name, `Execution error: ${message}`, err);
      }
    }

    if (name === 'search_skills') {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return { error: `Permission denied for tool "${name}"` };
      }
      if (!context?.attachedSkills?.length) {
        this.logger.debug(`completed`);
        return { error: 'No skills are attached to this agent' };
      }
      const result = this.searchAttachedSkills(String(args.query ?? ''), context.attachedSkills);
      this.logger.debug(`completed`);
      return result;
    }

    if (name === 'list_skills' && Array.isArray(context?.attachedSkills) && args.scope !== 'workspace' && args.includeAll !== true) {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return { error: `Permission denied for tool "${name}"` };
      }
      const result = this.formatAttachedSkills(context.attachedSkills);
      this.logger.debug(`completed`);
      return result;
    }

    if (tool && tool.group !== MCP_TOOL_GROUP) {
      if (!permissions.includes(name)) {
        this.logger.debug(`completed`);
        return { error: `Permission denied for tool "${name}"` };
      }

      if (this.isSkillAccessTool(name) && permittedSkillRefs.length === 0) {
        this.logger.debug(`completed`);
        return { error: `Permission denied for skill tool "${name}"` };
      }

      if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, permittedSkillRefs)) {
        this.logger.debug(`completed`);
        return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
      }

      // Custom runtimes validate the approved revision and record rejected attempts.
      // Rejecting here would omit that revision's execution trace.
      if (!context?.customTools?.has(name)) {
        const validation = await this.validate(tool.parametersSchema, args);
        if (!validation.valid) {
          this.logger.debug(`completed`);
          return {
            success: false,
            code: 'TOOL_VALIDATION_ERROR',
            error: `Validation error: ${validation.message}`,
            nextStep: 'Review the advertised parameter schema and correct the input before retrying.',
          };
        }
      }

      try {
        let result: unknown;
        if (this.workspaceDispatcher.has(name)) {
          result = await this.workspaceDispatcher.execute(name, args, abortSignal, context?.executionScope);
        } else if (tool.execute) {
          // Browser ownership comes from the captured execution scope, never
          // hidden arguments supplied through the discovery proxy.
          const executionArgs = { ...args };
          if (tool.group === WORK_BROWSER_TOOL_GROUP) delete executionArgs.__activeProjectId;
          result = await tool.execute(executionArgs, abortSignal, context?.executionScope);
        } else {
          result = { error: `Tool "${name}" has no execute handler` };
        }
        this.logger.debug(`completed`);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.debug(`completed`);
        return this.toToolFailure(name, `Execution error: ${message}`, err);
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

    this.logger.debug(`completed`);
    return { error: tool ? `MCP tool "${name}" is not available from the attached MCP servers` : `Tool "${name}" not found` };
  }

  async findMcp(query: string, includeSchema: boolean, permittedMcpNames: string[]): Promise<SearchResult[]> {
    this.logger.debug(`input=query="${query}", includeSchema=${includeSchema}, permittedMcpNames=${permittedMcpNames.length}`);
    const terms = this.extractMcpSearchTerms(query);
    const allTools = await this.listPermittedMcpTools(permittedMcpNames);

    const matches =
      terms.length === 0
        ? allTools
        : allTools
            .map((tool) => ({ tool, score: this.scoreMcpToolMatch(tool, terms) }))
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .map(({ tool }) => tool);

    const result = matches.map((tool) => {
      const item: SearchResult = { name: tool.name, description: tool.description };
      if (includeSchema) item.parameters = tool.parametersSchema;
      return item;
    });
    this.logger.debug(`completed`);
    return result;
  }

  async executeMcp(name: string, args: Record<string, unknown>, permittedMcpNames: string[], abortSignal?: AbortSignal): Promise<unknown> {
    this.logger.debug(`input=name="${name}", args=${summarizeToolArgs(args)}, permittedMcpNames=${permittedMcpNames.length}`);
    const tool = await this.resolvePermittedMcpTool(name, permittedMcpNames);
    if (!tool) {
      this.logger.debug(`completed`);
      return { error: `MCP tool "${name}" not found` };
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

  private async validate(schema: ToolParametersSchema, args: Record<string, unknown>): Promise<{ valid: boolean; message?: string }> {
    if (!schema) {
      return { valid: true };
    }
    const cacheKey = JSON.stringify(schema);
    let validate = this.validatorCache.get(cacheKey);
    if (!validate) {
      if (!this.ajv) this.ajv = new (await loadAjv())({ allErrors: true, strict: false, validateFormats: false });
      let ajv = this.ajv;
      if (String(schema.$schema ?? '').includes('2020-12')) {
        if (!this.ajv2020) this.ajv2020 = new (await loadAjv2020())({ allErrors: true, strict: false, validateFormats: false });
        ajv = this.ajv2020;
      }
      try {
        validate = ajv.compile(schema);
      } catch (error) {
        this.logger.error({ error }, 'Invalid registered tool schema');
        return { valid: false, message: 'Registered tool schema is invalid. Review the tool definition before retrying.' };
      }
      this.validatorCache.set(cacheKey, validate);
    }
    const valid = validate(args);
    if (!valid) {
      const messages = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('; ');
      return { valid: false, message: messages };
    }
    return { valid: true };
  }

  private toToolFailure(name: string, errorMessage: string, originalError: unknown): Record<string, unknown> {
    const normalized = errorMessage.toLowerCase();
    const code =
      normalized.includes('permission') || normalized.includes('denied')
        ? 'TOOL_PERMISSION_DENIED'
        : normalized.includes('not found')
          ? 'TOOL_NOT_FOUND'
          : 'TOOL_EXECUTION_ERROR';
    const cause =
      code === 'TOOL_PERMISSION_DENIED'
        ? 'The agent does not have permission or configuration required for this tool action.'
        : code === 'TOOL_NOT_FOUND'
          ? 'The tool input references a resource that is not present in the current workspace or runtime.'
          : 'The tool failed while processing the request.';
    return {
      success: false,
      error: errorMessage,
      code,
      cause,
      nextStep: `Review the input and configuration for ${name}, then retry with corrected arguments.`,
      details: {
        tool: name,
        originalError: originalError instanceof Error ? originalError.message : String(originalError),
      },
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
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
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
      return {
        success: false,
        code: 'TOOL_VALIDATION_ERROR',
        error: `Validation error: ${validation.message}`,
        nextStep: 'Review the advertised parameter schema and correct the input before retrying.',
      };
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

  private normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }

  private extractMcpSearchTerms(query: string): string[] {
    return query
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.trim())
      .filter(Boolean)
      .filter((term) => !/^https?:\/\//.test(term))
      .map((term) => term.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''))
      .filter((term) => term.length > 0)
      .filter((term) => !['mcp', 'tool', 'tools', 'server', 'servers', 'url'].includes(term));
  }

  private scoreMatch(tool: ToolDefinition, terms: string[]): number {
    const name = tool.name.toLowerCase();
    const desc = tool.description.toLowerCase();

    let score = 0;
    for (const term of terms) {
      const nameMatch = name.includes(term);
      const descMatch = desc.includes(term);
      if (!nameMatch && !descMatch) return 0;
      if (nameMatch) score += 2;
      if (descMatch) score += 1;
    }
    return score;
  }

  private scoreMcpToolMatch(tool: McpToolDescriptor, terms: string[]): number {
    const name = tool.name.toLowerCase();
    const desc = tool.description.toLowerCase();

    let score = 0;
    for (const term of terms) {
      const nameMatch = name.includes(term);
      const descMatch = desc.includes(term);
      if (!nameMatch && !descMatch) return 0;
      if (nameMatch) score += 2;
      if (descMatch) score += 1;
    }
    return score;
  }
}
