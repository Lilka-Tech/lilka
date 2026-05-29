import type { UUID } from '@/server/shared/types/uuid';

export abstract class ToolCallPermissionContract {
  abstract replaceAgentPermissions(agentId: UUID, permissions: UUID[]): Promise<void>;
  abstract deleteAgentPermissions(agentId: UUID): Promise<void>;
}
