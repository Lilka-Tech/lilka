import type { CSSProperties } from 'react';
import { PromptTab } from '@/client/lilka/features/console/views/AgentsView/tabs/PromptTab';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

interface AgentPromptSectionProps {
  agent: AgentResponse;
}

/**
 * Agent Prompt section. Wraps the existing PromptTab component,
 * which provides the full prompt editor with token counting,
 * save status, and version history.
 */
export function AgentPromptSection({ agent }: AgentPromptSectionProps) {
  return (
    <div style={rootStyle}>
      <PromptTab agent={agent} />
    </div>
  );
}
