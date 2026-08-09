import type { CSSProperties } from 'react';
import { RunsTab } from '@/client/lilka/features/console/views/AgentsView/tabs/RunsTab';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

interface AgentExecutionsSectionProps {
  agent: AgentResponse;
  projectId?: string;
}

/**
 * Agent Executions section. Wraps the existing RunsTab component,
 * which provides execution history with status, duration, and errors.
 */
export function AgentExecutionsSection({ agent, projectId }: AgentExecutionsSectionProps) {
  return (
    <div style={rootStyle}>
      <RunsTab agent={agent} projectId={projectId} />
    </div>
  );
}
