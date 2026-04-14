import { Injectable } from '@nestjs/common';
import type { McpEntity } from '../../domain/entities/mcp.entity';

export interface McpConnectResult {
  success: boolean;
  error?: string;
}

@Injectable()
export class McpFormatter {
  toDto(entity: McpEntity) {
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

  toDtoList(entities: McpEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }

  toCreateOutput(result: { mcp: McpEntity; connect: McpConnectResult }) {
    return {
      mcp: this.toDto(result.mcp),
      connect: result.connect,
    };
  }

  toUpdateOutput(result: { mcp: McpEntity | null; connect: McpConnectResult }) {
    return {
      mcp: result.mcp ? this.toDto(result.mcp) : null,
      connect: result.connect,
    };
  }
}
