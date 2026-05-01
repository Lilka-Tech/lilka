import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { McpPermissionInput, ToolPermissionInput, ToolSetBuildOptions } from '../dtos/messages.dto';

@Injectable()
export class ToolSetBuilderService {
  constructor(private readonly logger: PinoLogger) {}

  extractPermittedNames(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): string[] {
    this.logger.info(`input=permissions.length=${permissions.length}`);
    const names: string[] = [];
    for (const perm of permissions) {
      const name = perm.tool?.name;
      if (!name) continue;
      if (this.shouldSkipSubagentTool(name, options)) continue;
      names.push(name);
    }
    return names;
  }

  extractPermittedMcpNames(permissions: McpPermissionInput[]): string[] {
    this.logger.info(`input=mcpPermissions.length=${permissions.length}`);
    const names: string[] = [];
    for (const permission of permissions) {
      const name = permission.mcp?.name;
      if (name) names.push(name);
    }
    return names;
  }

  private shouldSkipSubagentTool(toolName: string, options?: ToolSetBuildOptions): boolean {
    if (!options?.subagentToolNames?.includes(toolName)) return false;
    const depth = options.currentDepth ?? 0;
    const maxDepth = options.maxDepth ?? 3;
    if (depth + 1 >= maxDepth) return true;
    if (toolName === 'spawn_subagent_team' && depth > 0) return true;
    return false;
  }
}
