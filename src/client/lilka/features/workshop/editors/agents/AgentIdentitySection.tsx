import type { CSSProperties } from 'react';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfigTab } from '@/client/lilka/features/console/views/AgentsView/tabs/ConfigTab';
import { t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { AgentRuntimeSection } from './AgentRuntimeSection';
import './decision-graph.css';

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'auto',
};

const executionWrapStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px) 0',
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

interface AgentIdentitySectionProps {
  agent: AgentResponse;
  projectId?: string;
}

/** Identity, agent type, model sequence, and System-1-only generation parameters. */
export function AgentIdentitySection({ agent, projectId }: AgentIdentitySectionProps) {
  return (
    <div style={rootStyle}>
      <p role="note" style={{ padding: '0 20px', fontSize: 12, color: 'var(--lk-fg-3)' }}>
        {uiText('harness.implementation.save.agent')}
      </p>
      {projectId ? (
        <div style={executionWrapStyle}>
          <CollapsibleCard defaultExpanded title={uiText('agentRuntime.selector.label')} subtitle={uiText('agentRuntime.selector.executionTypeHint')}>
            <AgentRuntimeSection agent={agent} projectId={projectId} embedded />
          </CollapsibleCard>
        </div>
      ) : null}
      <ConfigTab agent={agent} />
    </div>
  );
}
