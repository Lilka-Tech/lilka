import { Injectable } from '@nestjs/common';
import { DeepPartial } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { QueryToolByIdUseCase } from '@/server/lilka/tools/domain/use-cases/query-tool-by-id.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

export type AcpToolPermissionInput = DeepPartial<ToolCallPermissionEntity>;

/**
 * ACP agents don't do direct function-calling, so most TOOL permissions are
 * meaningless for them. The exceptions are Filesystem/Git tools and `run_shell`,
 * whose presence is used purely as a signal to grant `fs`/`terminal` ACP client
 * capabilities (see AcpStreamAdapter.resolveClientCapabilities). MCP and SKILL
 * permissions are always preserved since those are surfaced through other
 * ACP-native channels (session/new mcpServers, system prompt preamble).
 */
@Injectable()
export class AcpToolPermissionFilterService {
  private static readonly ALLOWED_GROUP_SLUGS = new Set(['filesystem', 'git']);
  private static readonly ALLOWED_TOOL_NAMES = new Set(['run_shell']);

  constructor(private readonly queryToolById: QueryToolByIdUseCase) {}

  async filter(permissions: AcpToolPermissionInput[]): Promise<AcpToolPermissionInput[]> {
    const keep = await Promise.all(permissions.map((permission) => this.isPermitted(permission)));
    return permissions.filter((_permission, index) => keep[index]);
  }

  private async isPermitted(permission: AcpToolPermissionInput): Promise<boolean> {
    if (permission.kind !== ToolCallPermissionKind.TOOL) return true;
    if (!permission.toolId) return false;

    const tool = await this.queryToolById.execute(permission.toolId as string);
    if (!tool) return false;

    if (AcpToolPermissionFilterService.ALLOWED_TOOL_NAMES.has(tool.name)) return true;

    const groupSlug = tool.group?.slug;
    return Boolean(groupSlug && AcpToolPermissionFilterService.ALLOWED_GROUP_SLUGS.has(groupSlug));
  }
}
