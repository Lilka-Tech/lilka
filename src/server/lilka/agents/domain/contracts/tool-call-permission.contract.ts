import type { UUID } from 'node:crypto';

export abstract class ToolCallPermissionContract {
  abstract replaceAgentPermissions(agentId: UUID, permissions: UUID[]): Promise<void>;
  abstract deleteAgentPermissions(agentId: UUID): Promise<void>;
}
