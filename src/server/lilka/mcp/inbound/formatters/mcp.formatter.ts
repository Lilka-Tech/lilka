import { Injectable } from '@nestjs/common';
import type { McpEntity } from '../../domain/entities/mcp.entity';
import type { McpConnectResult } from '../../domain/types/mcp.types';

@Injectable()
export class McpFormatter {
  toMcpResponse(entity: McpEntity) {
    return {
      id: entity.id,
      name: entity.name,
      transport: entity.transport,
      command: entity.command ?? null,
      args: entity.args ?? null,
      url: entity.url ?? null,
      envData: entity.envData ?? null,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  toMcpListResponse(entities: McpEntity[]) {
    return entities.map((entity) => this.toMcpResponse(entity));
  }

  toMcpCreateConnectResponse(result: { mcp: McpEntity; connect: McpConnectResult }) {
    return {
      mcp: this.toMcpResponse(result.mcp),
      connect: result.connect,
    };
  }

  toMcpUpdateConnectResponse(result: { mcp: McpEntity | null; connect: McpConnectResult }) {
    return {
      mcp: result.mcp ? this.toMcpResponse(result.mcp) : null,
      connect: result.connect,
    };
  }
}
