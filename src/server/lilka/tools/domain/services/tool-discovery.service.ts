import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { PinoLogger } from 'nestjs-pino';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolDefinition, ToolParametersSchema } from '../types/tool.type';
import type { ToolSearchResult as SearchResult } from '../types/tool-search-result.type';
import { WorkspaceToolDispatcher } from './workspace-tool-dispatcher.service';

export type { ToolSearchResult as SearchResult } from '../types/tool-search-result.type';

@Injectable()
export class ToolDiscoveryService {
  private readonly ajv = new Ajv({ allErrors: true });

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
    // Empty query returns all permitted tools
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

  // Return is a heterogeneous union: the raw tool output (shape-dependent on
  // the invoked tool) or the structured error envelope below. `unknown` keeps
  // callers honest; they narrow at the call site.
  async execute(name: string, args: Record<string, unknown>, permissions: string[]): Promise<unknown> {
    this.logger.info(`input=name="${name}", args=${JSON.stringify(args)}, permissions=${permissions.length}`);
    // 1. Resolve tool first (so unknown tool takes priority over permission denied)
    const tool = this.resolve(name);
    if (!tool) {
      this.logger.info(`completed`);
      return { error: `Tool "${name}" not found` };
    }

    // 2. Permission check
    if (!permissions.includes(name)) {
      this.logger.info(`completed`);
      return { error: `Permission denied for tool "${name}"` };
    }

    // 3. Validate args
    const validation = this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      this.logger.info(`completed`);
      return { error: `Validation error: ${validation.message}` };
    }

    // 4. Execute
    try {
      let result: unknown;
      if (this.workspaceDispatcher.has(name)) {
        result = await this.workspaceDispatcher.execute(name, args);
      } else if (tool.execute) {
        result = await tool.execute(args);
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
      if (permSet.has(tool.name) && !seen.has(tool.name)) {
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
