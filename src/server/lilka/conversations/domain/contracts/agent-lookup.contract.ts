import type { AgentDetails } from '../types/agent-details.type';

/**
 * Port for resolving an agent by id without coupling the conversations
 * domain to the agents/ module's ORM entity.
 */
export abstract class AgentLookupContract {
  abstract queryAgentById(id: string): Promise<AgentDetails | null>;
}
