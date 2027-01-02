import type { CSSProperties } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Text } from '@/client/lilka/components/ui/text';
import { resolveAgentModelName } from '@/client/lilka/features/console/views/AgenciesView/lineStationsModel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  maxWidth: 'var(--lk-content-max)',
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  padding: 16,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
};

const nameStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const descStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
};

interface AgencyParticipantsSectionProps {
  agency: AgencyResponse;
}

/**
 * Agency Participants section. Shows agents involved in the agency workflow.
 */
export function AgencyParticipantsSection({ agency }: AgencyParticipantsSectionProps) {
  const navigate = useNavigate();
  const { projectId } = useParams();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const allAgents = agentsQuery.data ?? [];

  // Extract agent IDs from steps
  const steps = (agency as AgencyResponse & { steps?: { agentId?: string }[] }).steps ?? [];
  const agentIds = [...new Set(steps.map((s) => s.agentId).filter(Boolean))] as string[];
  const participants = allAgents.filter((a) => agentIds.includes(a.id));

  if (participants.length === 0) {
    return (
      <div style={rootStyle}>
        <EmptyState
          icon="Agents"
          title={uiText('workshop.no.participants.92e6d8')}
          description={uiText('workshop.add.agents.to.workflow.steps.to.see.them.here.1380f0')}
          density="panel"
        />
      </div>
    );
  }

  return (
    <div style={rootStyle}>
      <Text as="h2" size={14} weight={700} tone="secondary" style={{ margin: 0 }}>
        {uiText('components.participants.da5613')} {participants.length}
      </Text>
      {participants.map((agent) => {
        const modelName = resolveAgentModelName(agent);
        return (
          <button
            key={agent.id}
            type="button"
            style={{ ...cardStyle, textAlign: 'left', cursor: 'pointer' }}
            onClick={() =>
              navigate(projectId ? `/projects/${projectId}/harness/resources/agents/${encodeURIComponent(agent.id)}/identity` : '/console/intelligence/catalog')
            }
            aria-label={uiText('harness.implementation.openAgent', { name: agent.name })}
          >
            <Icon name="Agents" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={nameStyle}>{agent.name}</span>
                {modelName ? (
                  <span
                    style={{
                      fontSize: 10,
                      fontFamily: 'var(--lk-ff-mono)',
                      color: 'var(--lk-fg-3)',
                      padding: '1px 6px',
                      borderRadius: 999,
                      border: '1px solid var(--lk-border)',
                      background: 'var(--lk-bg-2-solid)',
                    }}
                  >
                    {modelName}
                  </span>
                ) : null}
              </div>
              {agent.description && <div style={descStyle}>{agent.description}</div>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
