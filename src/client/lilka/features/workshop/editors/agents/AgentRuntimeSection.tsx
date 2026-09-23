import { ScopedHookConfiguration } from '@/client/lilka/features/hooks';
import { AgentRuntimeMatrix } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeEditor';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  const runtime = trpc.agentRouter.queryAgentEffectiveRuntime.useQuery(
    { agentId: agent.id, projectId },
    { enabled: Boolean(agent.id && projectId) },
  );
  return (
    <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box', display: 'grid', gap: 16 }}>
      {runtime.data ? <AgentRuntimeMatrix operations={runtime.data.operations} effectivePolicyHash={runtime.data.effectivePolicyHash} /> : null}
      <ScopedHookConfiguration owner={{ type: 'agent', id: agent.id }} inheritedScopes={projectId ? ['user', 'project'] : ['user']} />
    </div>
  );
}
