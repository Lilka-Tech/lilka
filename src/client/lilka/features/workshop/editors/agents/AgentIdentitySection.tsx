import type { CSSProperties } from 'react';
import { ConfigTab } from '@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

interface AgentIdentitySectionProps {
  agent: AgentResponse;
}

/**
 * Agent Identity section. Wraps the existing ConfigTab component,
 * which provides editing of name, description, avatar, model,
 * temperature, and other identity-related configurations.
 */
export function AgentIdentitySection({ agent }: AgentIdentitySectionProps) {
  return (
    <div style={rootStyle}>
      <ConfigTab agent={agent} />
    </div>
  );
}
