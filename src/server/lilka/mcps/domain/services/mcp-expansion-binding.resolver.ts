import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { McpActionSurfaceExpansionListSchema } from '../schemas/mcp-action-surface-expansion.schema';
import type { McpExpansionBinding } from '../schemas/mcp-action-surface-expansion.schema';

export function resolveMcpExpansionBindings(permissions: ToolCallPermissionEntity[]): McpExpansionBinding[] {
  const bindings: McpExpansionBinding[] = [];
  for (const permission of permissions) {
    if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) continue;
    const parsed = McpActionSurfaceExpansionListSchema.safeParse(permission.mcp.actionSurfaceExpansion ?? null);
    if (!parsed.success || !parsed.data?.length) continue;
    for (const expansion of parsed.data) {
      bindings.push({ mcpId: permission.mcp.id, mcpName: permission.mcp.name, expansion });
    }
  }
  return bindings;
}
