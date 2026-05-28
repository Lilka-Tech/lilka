import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { PinoLogger } from 'nestjs-pino';
import type { McpTool } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import { QueryMcpToolsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-tools.use-case';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolSearchResult as SearchResult, ToolDefinition, ToolParametersSchema } from '../types/tool.types';
import { WorkspaceToolDispatcher } from './workspace-tool-dispatcher.service';

export type { ToolSearchResult as SearchResult } from '../types/tool.types';

@Injectable()
export class ToolDiscoveryService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
  private readonly skillAccessToolNames = ['search_skills', 'read_skill', 'execute_skill_script'];

  constructor(
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
    private readonly queryMcpToolsUseCase: QueryMcpToolsUseCase,
    private readonly executeMcpToolUseCase: ExecuteMcpToolUseCase,
  ) {}

  search(query: string, includeSchema: boolean, permissions: string[]): SearchResult[] {
    this.logger.info(`input=query="${query}", includeSchema=${includeSchema}, permissions=${permissions.length}`);
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const permSet = new Set(permissions);

    const allTools = this.getAllPermittedTools(permSet);

    let result: SearchResult[];
    if (terms.length === 0) {
      result = allTools.map((tool) => {
        const r: SearchResult = { name: tool.name, description: tool.description };
        if (includeSchema) {
          r.parameters = tool.parametersSchema;
        }
        return r;
      });
    } else {
      const scored = allTools
        .map((tool) => ({ tool, score: this.scoreMatch(tool, terms) }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score);

      result = scored.map(({ tool }) => {
        const r: SearchResult = { name: tool.name, description: tool.description };
        if (includeSchema) {
          r.parameters = tool.parametersSchema;
        }
        return r;
      });
    }
    this.logger.info(`completed`);
    return result;
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    permissions: string[],
    abortSignal?: AbortSignal,
    permittedSkillRefs: string[] = [],
  ): Promise<unknown> {
    this.logger.info(`input=name="${name}", args=${JSON.stringify(args)}, permissions=${permissions.length}`);
    const tool = this.resolve(name);
    if (!tool) {
      this.logger.info(`completed`);
      return { error: `Tool "${name}" not found` };
    }

    if (tool.group === 'mcp') {
      this.logger.info(`completed`);
      return { error: `MCP tool "${name}" must be executed with execute_mcp` };
    }

    if (!permissions.includes(name)) {
      this.logger.info(`completed`);
      return { error: `Permission denied for tool "${name}"` };
    }

    if (this.isSkillAccessTool(name) && permittedSkillRefs.length === 0) {
      this.logger.info(`completed`);
      return { error: `Permission denied for skill tool "${name}"` };
    }

    if (this.requiresSkillRef(name) && !this.isSkillRefPermitted(args.ref, permittedSkillRefs)) {
      this.logger.info(`completed`);
      return { error: `Permission denied for skill "${String(args.ref ?? '')}"` };
    }

    const validation = this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      this.logger.info(`completed`);
      return { error: `Validation error: ${validation.message}` };
    }

    try {
      let result: unknown;
      if (this.workspaceDispatcher.has(name)) {
        result = await this.workspaceDispatcher.execute(name, args, abortSignal);
      } else if (tool.execute) {
        result = await tool.execute(args, abortSignal);
      } else {
        result = { error: `Tool "${name}" has no execute handler` };
      }
      if (name === 'search_skills') result = this.filterSkillSearchResults(result, permittedSkillRefs);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.info(`completed`);
      return { error: `Execution error: ${message}` };
    }
  }

  async findMcp(query: string, includeSchema: boolean, permittedMcpNames: string[]): Promise<SearchResult[]> {
    this.logger.info(`input=query="${query}", includeSchema=${includeSchema}, permittedMcpNames=${permittedMcpNames.length}`);
    const terms = this.extractMcpSearchTerms(query);
    const allTools = await this.queryMcpToolsUseCase.execute(permittedMcpNames);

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
    this.logger.info(`completed`);
    return result;
  }

  async executeMcp(name: string, args: Record<string, unknown>, permittedMcpNames: string[], abortSignal?: AbortSignal): Promise<unknown> {
    this.logger.info(`input=name="${name}", args=${JSON.stringify(args)}, permittedMcpNames=${permittedMcpNames.length}`);
    const tools = await this.queryMcpToolsUseCase.execute(permittedMcpNames);
    const tool = this.resolveMcpTool(name, tools);
    if (!tool) {
      this.logger.info(`completed`);
      return { error: `MCP tool "${name}" not found` };
    }

    if (!this.isMcpToolPermitted(tool, permittedMcpNames)) {
      this.logger.info(`completed`);
      return { error: `Permission denied for MCP tool "${tool.name}"` };
    }

    const validation = this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      this.logger.info(`completed`);
      return { error: `Validation error: ${validation.message}` };
    }

    const result = await this.executeMcpToolUseCase.execute(tool.name, args, abortSignal);
    this.logger.info(`completed`);
    return result;
  }

  private resolve(name: string): ToolDefinition | null {
    if (this.workspaceDispatcher.has(name)) {
      return this.workspaceDispatcher.getSchema(name);
    }
    return this.toolRegistry.get(name) ?? null;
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

  private filterSkillSearchResults(result: unknown, permittedSkillRefs: string[]): unknown {
    if (!Array.isArray(result)) return result;
    return result.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Record<string, unknown>;
      return ['ref', 'id', 'name'].some((key) => this.isSkillRefPermitted(candidate[key], permittedSkillRefs));
    });
  }

  private normalizeSkillRef(ref: string): string {
    return ref.trim().toLowerCase();
  }

  private validate(schema: ToolParametersSchema, args: Record<string, unknown>): { valid: boolean; message?: string } {
    if (!schema || !schema.properties) {
      return { valid: true };
    }
    const validate = this.ajv.compile(schema);
    const valid = validate(args);
    if (!valid) {
      const messages = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`).join('; ');
      return { valid: false, message: messages };
    }
    return { valid: true };
  }

  private getAllPermittedTools(permSet: Set<string>): ToolDefinition[] {
    const tools: ToolDefinition[] = [];
    const seen = new Set<string>();

    for (const tool of this.toolRegistry.values()) {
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

  private resolveMcpTool(name: string, tools: McpTool[]): McpTool | null {
    const exact = tools.find((tool) => tool.name === name);
    if (exact) return exact;

    const suffixMatches = tools.filter((tool) => tool.name.endsWith(`_${name}`));
    if (suffixMatches.length === 1) return suffixMatches[0];
    return null;
  }

  private isMcpToolPermitted(tool: McpTool, permittedMcpNames: string[]): boolean {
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

  private scoreMcpToolMatch(tool: McpTool, terms: string[]): number {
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
