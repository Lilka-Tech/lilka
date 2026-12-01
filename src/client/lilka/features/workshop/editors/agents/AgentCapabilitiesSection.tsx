import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { SkillsTab } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

interface AgentCapabilitiesSectionProps {
  agent: AgentResponse;
}

/**
 * Agent Capabilities section. Wraps the existing SkillsTab component,
 * which provides skills, tools, MCPs management with add/remove/toggle.
 */
export function AgentCapabilitiesSection({ agent }: AgentCapabilitiesSectionProps) {
  const navigate = useNavigate();
  return (
    <div style={rootStyle}>
      <SkillsTab agent={agent} onOpenMarketplace={() => navigate('/console/market')} />
    </div>
  );
}
