import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  return (
    <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <ScopedHookConfiguration owner={{ type: 'agent', id: agent.id }} inheritedScopes={projectId ? ['user', 'project'] : ['user']} />
    </div>
  );
}
