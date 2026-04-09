import { Injectable } from '@nestjs/common';
import { jsonSchema, tool, type ToolSet, type Tool } from 'ai';
import { ToolRegistry } from '@/server/modules/tools/outbound/ports/tool.registry';

export interface ToolPermissionInput {
  tool?: { name: string } | null;
  needsApproval: boolean;
}

export interface ToolSetBuildOptions {
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
}

@Injectable()
export class ToolSetBuilderService {
  constructor(private readonly toolRegistry: ToolRegistry) {}

  buildToolSet(
    permissions: ToolPermissionInput[],
    options?: ToolSetBuildOptions,
  ): ToolSet {
    const tools: Record<string, any> = {};

    for (const permission of permissions) {
      const toolName = permission.tool?.name;
      if (!toolName) continue;

      // Handle subagent tool filtering by depth
      if (options?.subagentToolNames?.includes(toolName)) {
        if (this.shouldSkipSubagentTool(toolName, options)) continue;

        // Subagent tools are schema-only (intercepted by stream handler)
        const registered = this.toolRegistry.get(toolName);
        if (registered) {
          tools[toolName] = tool({
            description: registered.description,
            inputSchema: jsonSchema(registered.parametersSchema),
          });
        }
        continue;
      }

      const registered = this.toolRegistry.get(toolName);
      if (!registered) continue;

      if (!registered.execute) {
        tools[toolName] = tool({
          description: registered.description,
          inputSchema: jsonSchema<any>(registered.parametersSchema),
        });
        continue;
      }

      const toolConfig: Tool<unknown, unknown> = {
        description: registered.description,
        inputSchema: jsonSchema<any>(registered.parametersSchema),
        execute: registered.execute,
      };

      tools[toolName] = tool(toolConfig);
    }

    return tools;
  }

  extractApprovalRequired(permissions: ToolPermissionInput[]): Set<string> {
    const approvalSet = new Set<string>();
    for (const permission of permissions) {
      const toolName = permission.tool?.name;
      if (toolName && permission.needsApproval) {
        approvalSet.add(toolName);
      }
    }
    return approvalSet;
  }

  private shouldSkipSubagentTool(
    toolName: string,
    options: ToolSetBuildOptions,
  ): boolean {
    const depth = options.currentDepth ?? 0;
    const maxDepth = options.maxDepth ?? 3;

    // Workers at max depth don't get subagent tools
    if (depth + 1 >= maxDepth) return true;

    // No nested teams
    if (toolName === 'spawn_subagent_team' && depth > 0) return true;

    return false;
  }
}
