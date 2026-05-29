import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { SKILL_ACCESS_TOOL_NAMES, type ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';

@Injectable()
export class ToolSetBuilderService {
  private readonly skillAccessToolNames: string[] = [...SKILL_ACCESS_TOOL_NAMES];

  constructor(
    @InjectPinoLogger(ToolSetBuilderService.name)
    private readonly logger: PinoLogger,
  ) {}

  extractPermittedNames(permissions: ToolCallPermissionEntity[], options?: ToolSetBuildOptions): string[] {
    this.logPermissionCount('extractPermittedNames', permissions);
    return this.toolPermissionNames(permissions).filter((name) => !this.isSubagentTool(name, options) && !this.isSkillAccessTool(name));
  }

  extractSubagentNames(permissions: ToolCallPermissionEntity[], options?: ToolSetBuildOptions): string[] {
    this.logPermissionCount('extractSubagentNames', permissions);
    return this.toolPermissionNames(permissions).filter((name) => this.isSubagentTool(name, options) && !this.shouldSkipSubagentTool(name, options));
  }

  extractSkillAccessNames(options?: ToolSetBuildOptions): string[] {
    this.logger.info(`Filtering skill access tools: ${JSON.stringify({ skillRefs: options?.skillRefs?.length ?? 0 })}`);
    if (!options?.skillRefs?.length) return [];
    return [...this.skillAccessToolNames];
  }

  extractPermittedMcpNames(permissions: ToolCallPermissionEntity[]): string[] {
    this.logPermissionCount('extractPermittedMcpNames', permissions);
    return permissions.flatMap((permission) => (this.isMcpPermission(permission) && permission.mcp?.name ? [permission.mcp.name] : []));
  }

  private toolPermissionNames(permissions: ToolCallPermissionEntity[]): string[] {
    return permissions.flatMap((permission) => (this.isToolPermission(permission) && permission.tool?.name ? [permission.tool.name] : []));
  }

  private isToolPermission(permission: ToolCallPermissionEntity): boolean {
    return permission.kind === ToolCallPermissionKind.TOOL || (!permission.kind && !!permission.tool);
  }

  private isMcpPermission(permission: ToolCallPermissionEntity): boolean {
    return permission.kind === ToolCallPermissionKind.MCP || (!permission.kind && !!permission.mcp);
  }

  private isSubagentTool(toolName: string, options?: ToolSetBuildOptions): boolean {
    return options?.subagentToolNames?.includes(toolName) === true;
  }

  private shouldSkipSubagentTool(toolName: string, options?: ToolSetBuildOptions): boolean {
    if (!options) return false;
    const depth = options.currentDepth ?? 0;
    const maxDepth = options.maxDepth ?? 3;
    if (depth + 1 >= maxDepth) return true;
    if (toolName === 'spawn_subagent_team' && depth > 0) return true;
    return false;
  }

  private isSkillAccessTool(toolName: string): boolean {
    return this.skillAccessToolNames.includes(toolName);
  }

  private logPermissionCount(method: string, permissions: ToolCallPermissionEntity[]): void {
    this.logger.info(`Filtering tool permissions: ${JSON.stringify({ method, permissions: permissions.length })}`);
  }
}
