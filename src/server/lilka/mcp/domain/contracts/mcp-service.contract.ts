import type { Result } from '@/server/shared/common/result.helper';
import type { McpEntity } from '../entities/mcp.entity';
import type { McpConnectResult, McpCreateData, McpUpdateData } from '../services/mcp.service';

export abstract class McpServiceContract {
  abstract warmupConnections(): Promise<Result<void>>;
  abstract createMcp(
    data: McpCreateData,
  ): Promise<Result<{ mcp: McpEntity; connect: McpConnectResult }>>;
  abstract updateMcp(
    data: McpUpdateData,
  ): Promise<Result<{ mcp: McpEntity | null; connect: McpConnectResult }>>;
  abstract deleteMcp(id: string): Promise<Result<void>>;
  abstract queryMcps(): Promise<Result<McpEntity[]>>;
  abstract queryMcpById(id: string): Promise<Result<McpEntity>>;
}
