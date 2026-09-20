import { AgentRuntimeEditor } from '@/client/lilka/features/projects/harness/sections/AgentRuntimeEditor';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentRuntimeSectionProps = {
  agent: AgentResponse;
  projectId: string;
};

export function AgentRuntimeSection({ agent, projectId }: AgentRuntimeSectionProps) {
  return (
    <div style={{ padding: '20px clamp(16px, 4vw, 28px)', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <p style={{ margin: '0 0 16px', fontSize: 12.5, lineHeight: 1.55, color: 'var(--lk-fg-3)' }}>{uiText('projects.behaviors.agentRuntime.workshopIntro')}</p>
      <AgentRuntimeEditor projectId={projectId} agent={agent} showHarnessLink />
    </div>
  );
}
