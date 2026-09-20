import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';

export type AcpToolStrategy = 'native' | 'mcp' | 'hybrid';

/** ACP agents always use hybrid: native fs/terminal plus lilka-workspace MCP for the rest. */
export function resolveAcpToolStrategy(_agent: AgentEntity): AcpToolStrategy {
  return 'hybrid';
}
