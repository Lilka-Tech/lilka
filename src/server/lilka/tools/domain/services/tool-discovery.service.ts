import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { ToolRegistryContract } from '../contracts/tool-registry.contract';
import type { ToolDefinition, ToolParametersSchema } from '../types/tool.type';
import type { ToolSearchResult as SearchResult } from '../types/tool-search-result.type';
import { WorkspaceToolDispatcher } from './workspace-tool-dispatcher.service';

export type { ToolSearchResult as SearchResult } from '../types/tool-search-result.type';

@Injectable()
export class ToolDiscoveryService {
  private readonly ajv = new Ajv({ allErrors: true });

  constructor(
    private readonly toolRegistry: ToolRegistryContract,
    private readonly workspaceDispatcher: WorkspaceToolDispatcher,
  ) {}

  search(query: string, includeSchema: boolean, permissions: string[]): SearchResult[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const permSet = new Set(permissions);

    const allTools = this.getAllPermittedTools(permSet);

    // Empty query returns all permitted tools
    if (terms.length === 0) {
      return allTools.map((tool) => {
        const result: SearchResult = { name: tool.name, description: tool.description };
        if (includeSchema) {
          result.parameters = tool.parametersSchema;
        }
        return result;
      });
    }

    const scored = allTools
      .map((tool) => ({ tool, score: this.scoreMatch(tool, terms) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);

    return scored.map(({ tool }) => {
      const result: SearchResult = { name: tool.name, description: tool.description };
      if (includeSchema) {
        result.parameters = tool.parametersSchema;
      }
      return result;
    });
  }

  // Return type is intentionally loose (`any`): callers and tests consume
  // either the raw tool output (whatever shape the individual tool returns)
  // or the structured error envelope below. Tightening this to `unknown`
  // forces every consumer through narrowing that doesn't carry its weight.
  async execute(name: string, args: Record<string, unknown>, permissions: string[]): Promise<any> {
    // 1. Resolve tool first (so unknown tool takes priority over permission denied)
    const tool = this.resolve(name);
    if (!tool) {
      return { error: `Tool "${name}" not found` };
    }

    // 2. Permission check
    if (!permissions.includes(name)) {
      return { error: `Permission denied for tool "${name}"` };
    }

    // 3. Validate args
    const validation = this.validate(tool.parametersSchema, args);
    if (!validation.valid) {
      return { error: `Validation error: ${validation.message}` };
    }

    // 4. Execute
    try {
      if (this.workspaceDispatcher.has(name)) {
        return await this.workspaceDispatcher.execute(name, args);
      }
      if (tool.execute) {
        return await tool.execute(args);
      }
      return { error: `Tool "${name}" has no execute handler` };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { error: `Execution error: ${message}` };
    }
  }

  private resolve(name: string): ToolDefinition | null {
    if (this.workspaceDispatcher.has(name)) {
      return this.workspaceDispatcher.getSchema(name);
    }
    return this.toolRegistry.get(name) ?? null;
  }

  private validate(
    schema: ToolParametersSchema,
    args: Record<string, unknown>,
  ): { valid: boolean; message?: string } {
    if (!schema || !schema.properties) {
      return { valid: true };
    }
    const validate = this.ajv.compile(schema);
    const valid = validate(args);
    if (!valid) {
      const messages = (validate.errors ?? [])
        .map((e) => `${e.instancePath || '/'} ${e.message}`)
        .join('; ');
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
