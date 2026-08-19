export abstract class AgentLookupContract {
  abstract findAgentById(id: string): Promise<{ id: string; scopeProjectId?: string | null } | null>;
}
