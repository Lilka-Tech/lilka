import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { McpExpansionBinding } from '../schemas/mcp-action-surface-expansion.schema';
import { inferMcpActionSurfaceExpansions } from './infer-mcp-action-surface-expansions';

export function resolveMcpExpansionBindings(permissions: ToolCallPermissionEntity[]): McpExpansionBinding[] {
  const bindings: McpExpansionBinding[] = [];
  for (const permission of permissions) {
    if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) continue;
    const tools = permission.mcp.tools ?? [];
    for (const expansion of inferMcpActionSurfaceExpansions(tools)) {
      bindings.push({ mcpId: permission.mcp.id, mcpName: permission.mcp.name, expansion });
    }
  }
  return bindings;
}
