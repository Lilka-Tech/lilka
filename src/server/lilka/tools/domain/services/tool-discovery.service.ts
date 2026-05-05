import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { PinoLogger } from 'nestjs-pino';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolSearchResult as SearchResult, ToolDefinition, ToolParametersSchema } from '../dtos/tool.dto';
import { WorkspaceToolDispatcher } from './workspace-tool-dispatcher.service';

export type { ToolSearchResult as SearchResult } from '../dtos/tool.dto';

@Injectable()
export class ToolDiscoveryService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

  constructor(
    private readonly logger: PinoLogger,
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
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

  async execute(name: string, args: Record<string, unknown>, permissions: string[], abortSignal?: AbortSignal): Promise<unknown> {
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
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.info(`completed`);
      return { error: `Execution error: ${message}` };
    }
  }

  findMcp(query: string, includeSchema: boolean, permittedMcpNames: string[]): SearchResult[] {
    this.logger.info(`input=query="${query}", includeSchema=${includeSchema}, permittedMcpNames=${permittedMcpNames.length}`);
    const terms = this.extractMcpSearchTerms(query);
    const mcpSet = new Set(permittedMcpNames.map((name) => this.normalizeMcpName(name)));
    const allTools = this.getAllPermittedMcpTools(mcpSet);

    const matches =
      terms.length === 0
        ? allTools
        : allTools
            .map((tool) => ({ tool, score: this.scoreMatch(tool, terms) }))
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
    const mcpSet = new Set(permittedMcpNames.map((mcpName) => this.normalizeMcpName(mcpName)));
    const tool = this.resolveMcpTool(name);
    if (!tool) {
      this.logger.info(`completed`);
      return { error: `MCP tool "${name}" not found` };
    }

    if (!this.isMcpToolPermitted(tool, mcpSet)) {
      this.logger.info(`completed`);
      return { error: `Permission denied for MCP tool "${tool.name}"` };
    }

    const validation = this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      this.logger.info(`completed`);
      return { error: `Validation error: ${validation.message}` };
    }

    try {
      const result = tool.execute ? await tool.execute(args, abortSignal) : { error: `MCP tool "${tool.name}" has no execute handler` };
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.info(`completed`);
      return { error: `Execution error: ${message}` };
    }
  }

  private resolve(name: string): ToolDefinition | null {
    if (this.workspaceDispatcher.has(name)) {
      return this.workspaceDispatcher.getSchema(name);
    }
    return this.toolRegistry.get(name) ?? null;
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

  private getAllPermittedMcpTools(mcpSet: Set<string>): ToolDefinition[] {
    const tools: ToolDefinition[] = [];
    for (const tool of this.toolRegistry.values()) {
      if (tool.group === 'mcp' && this.isMcpToolPermitted(tool, mcpSet)) {
        tools.push(tool);
      }
    }
    return tools;
  }

  private resolveMcpTool(name: string): ToolDefinition | null {
    const exact = this.toolRegistry.get(name);
    if (exact?.group === 'mcp') return exact;

    const suffixMatches = this.toolRegistry.values().filter((tool) => tool.group === 'mcp' && tool.name.endsWith(`_${name}`));
    if (suffixMatches.length === 1) return suffixMatches[0];
    return null;
  }

  private isMcpToolPermitted(tool: ToolDefinition, mcpSet: Set<string>): boolean {
    if (mcpSet.size === 0) return false;
    for (const mcpName of mcpSet) {
      if (tool.name.startsWith(`${mcpName}_`)) return true;
    }
    return false;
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
      if (!nameMatch && !descMatch) return 0; // AND logic: all terms must match
      if (nameMatch) score += 2; // name match weights more
      if (descMatch) score += 1;
    }
    return score;
  }
}
