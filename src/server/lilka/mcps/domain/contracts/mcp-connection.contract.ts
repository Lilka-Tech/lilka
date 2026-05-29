import type { UUID } from '@/server/shared/types/uuid';
import { McpEntity } from '../entities/mcp.entity';

export type McpDiscoveredTool = {
  sourceName: string;
  description: string;
  parametersSchema: Record<string, unknown>;
};

export abstract class McpConnectionContract {
  abstract connect(mcp: McpEntity): Promise<McpDiscoveredTool[]>;
  abstract disconnect(mcpId: UUID): Promise<void>;
  abstract callTool(mcpId: UUID, sourceName: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown>;
  abstract isConnected(mcpId: UUID): boolean;
}
