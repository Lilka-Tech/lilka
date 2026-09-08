import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';

export type AcpToolStrategy = 'native' | 'mcp' | 'hybrid';

export function resolveAcpToolStrategy(agent: AgentEntity): AcpToolStrategy {
  const raw = agent.acpOptions?.acpToolStrategy;
  if (raw === 'native' || raw === 'mcp' || raw === 'hybrid') return raw;
  return 'hybrid';
}
