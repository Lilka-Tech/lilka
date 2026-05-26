import { Injectable } from '@nestjs/common';
import type { McpDiscoveredTool } from '../../domain/contracts/mcp-connection.contract';
import { McpEntity, type McpTool } from '../../domain/entities/mcp.entity';

@Injectable()
export class McpToolMapper {
  normalizeMcpName(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '_');
  }

  toToolName(mcp: McpEntity, sourceName: string): string {
    return `${this.normalizeMcpName(mcp.name)}_${sourceName}`;
  }

  toEntity(mcp: McpEntity, discovered: McpDiscoveredTool): McpTool {
    return {
      mcpId: mcp.id,
      name: this.toToolName(mcp, discovered.sourceName),
      sourceName: discovered.sourceName,
      description: discovered.description,
      group: 'mcp',
      parametersSchema: discovered.parametersSchema,
    };
  }
}
