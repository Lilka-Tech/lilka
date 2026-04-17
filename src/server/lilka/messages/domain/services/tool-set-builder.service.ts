import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ToolPermissionInput, ToolSetBuildOptions } from '../types/tool-set-builder.type';

export type { ToolPermissionInput, ToolSetBuildOptions };

/**
 * Pure-domain logic for tool permission filtering.
 *
 * Runtime SDK tool construction (`tool()` / `jsonSchema()`) lives in
 * `outbound/adapters/tool-set-builder.adapter.ts` behind
 * `ToolSetBuilderContract`.
 */
@Injectable()
export class ToolSetBuilderService {
  constructor(private readonly logger: PinoLogger) {}

  extractApprovalRequired(permissions: ToolPermissionInput[]): Set<string> {
    this.logger.info(`input=permissions.length=${permissions.length}`);
    const approvalSet = new Set<string>();
    for (const permission of permissions) {
      const toolName = permission.tool?.name;
      if (toolName && permission.needsApproval) {
        approvalSet.add(toolName);
      }
    }
    this.logger.info(`completed`);
    return approvalSet;
  }

  extractPermittedNames(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): string[] {
    const names: string[] = [];
    for (const perm of permissions) {
      const name = perm.tool?.name;
      if (!name) continue;
      if (this.shouldSkipSubagentTool(name, options)) continue;
      names.push(name);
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
