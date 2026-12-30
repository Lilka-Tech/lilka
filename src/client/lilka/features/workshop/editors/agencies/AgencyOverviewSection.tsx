import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';

interface OverviewStepSummary {
  id: string;
  name: string;
  agentId?: string | null;
  parentId?: string | null;
}

interface OverviewAgentSummary {
  id: string;
  name: string;
}

const NOOP_STATIONS_QUERY = () => ({ data: undefined as OverviewStepSummary[] | undefined });
const NOOP_AGENTS_QUERY = () => ({ data: undefined as OverviewAgentSummary[] | undefined });

const MAX_PARTICIPANT_PILLS = 6;
const MAX_STATION_PREVIEW_CHARS = 200;

const rootStyle: CSSProperties = {
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
  maxWidth: 'var(--lk-content-max)',
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-panel)',
  overflow: 'hidden',
};

const cardHeaderStyle: CSSProperties = {
  padding: '16px 16px 0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg-2)',
};

const cardBodyStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const metricRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
};

const metricPillStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: 600,
  display: 'flex',
  gap: 4,
  alignItems: 'center',
  color: 'var(--lk-fg-3)',
};

const quickLinksStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 8,
};

const quickLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
  textAlign: 'left',
  width: '100%',
  transition: 'border-color 0.1s',
};

interface AgencyOverviewSectionProps {
  agency: AgencyResponse;
  onNavigate: (section: string) => void;
}

function resolveStationPreview(topLevelSteps: OverviewStepSummary[]): string {
  if (topLevelSteps.length === 0) return uiText('console.no.description.583d8a');
  const joined = topLevelSteps.map((step) => step.name).join(' → ');
  return joined.length > MAX_STATION_PREVIEW_CHARS ? `${joined.slice(0, MAX_STATION_PREVIEW_CHARS)}...` : joined;
}

function resolveParticipantLabels(uniqueAgentIds: string[], agents: OverviewAgentSummary[]): { visible: string[]; overflow: number } {
  const byId = new Map(agents.map((agent) => [String(agent.id), agent.name]));
  const labels = uniqueAgentIds.map((id) => byId.get(id) ?? id);
  return {
    visible: labels.slice(0, MAX_PARTICIPANT_PILLS),
    overflow: Math.max(0, labels.length - MAX_PARTICIPANT_PILLS),
  };
}

function AgencyOverviewSectionBody({
  agency,
  onNavigate,
  steps,
  agents,
}: {
  agency: AgencyResponse;
  onNavigate: (section: string) => void;
  steps: OverviewStepSummary[];
  agents: OverviewAgentSummary[];
}) {
  const topLevelSteps = steps.filter((step) => !step.parentId);
  const entryStation = agency.entryStepId ? topLevelSteps.find((step) => step.id === agency.entryStepId) : undefined;
  const uniqueAgentIds = [...new Set(steps.map((step) => step.agentId).filter(Boolean))] as string[];
  const { visible: participantLabels, overflow: participantOverflow } = resolveParticipantLabels(uniqueAgentIds, agents);
  const continuousLoop = Boolean(agency.continuousLoop);

  return (
    <div style={rootStyle}>
      {/* Details card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('chat.details.6dd94e')}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('chat.edit.2b5f23')} ${uiText('chat.details.6dd94e')}`}
            onClick={() => onNavigate('details')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('chat.edit.2b5f23')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Agency" size="sm" /> {uiText('components.agency.0a20ba')}
            </span>
            <span style={metricPillStyle}>
              <Icon name="Split" size="sm" /> {topLevelSteps.length} {uiText('lines.stations.stationsMetaCount')}
            </span>
            <span style={metricPillStyle}>{continuousLoop ? uiText('lines.stations.continuousLoopCap') : 'Finite flow'}</span>
          </div>
          <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
            {agency.description || uiText('console.no.description.583d8a')}
          </Text>
        </div>
      </div>

      {/* Workflow card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('components.workflow.f7cf4e')}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('chat.edit.2b5f23')} ${uiText('components.workflow.f7cf4e')}`}
            onClick={() => onNavigate('flow')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('chat.edit.2b5f23')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Split" size="sm" /> {topLevelSteps.length} {uiText('lines.stations.stationsMetaCount')}
            </span>
            {entryStation ? <span style={metricPillStyle}>{entryStation.name}</span> : null}
          </div>
          <Text as="p" size={12} tone="muted" leading={1.5} style={{ margin: 0 }}>
            {resolveStationPreview(topLevelSteps)}
          </Text>
        </div>
      </div>

      {/* Participants card */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('components.participants.5bb68a')}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${uiText('components.manage.e6c8ac')} ${uiText('components.participants.5bb68a')}`}
            onClick={() => onNavigate('participants')}
            style={{ height: 24, fontSize: 11 }}
          >
            {uiText('components.manage.e6c8ac')}
          </Button>
        </div>
        <div style={cardBodyStyle}>
          <div style={metricRowStyle}>
            <span style={metricPillStyle}>
              <Icon name="Agents" size="sm" /> {uniqueAgentIds.length} {uiText('components.agents.9930c6').toLowerCase()}
            </span>
            {participantLabels.map((label) => (
              <span key={label} style={metricPillStyle}>
                {label}
              </span>
            ))}
            {participantOverflow > 0 ? <span style={metricPillStyle}>+{participantOverflow}</span> : null}
          </div>
        </div>
      </div>

      {/* Quick links */}
      <div style={cardStyle}>
        <div style={cardHeaderStyle}>
          <span style={cardTitleStyle}>{uiText('workshop.shortcuts.c7f81c')}</span>
        </div>
        <div style={cardBodyStyle}>
          <div style={quickLinksStyle}>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('flow')}>
              <Icon name="Split" size="sm" /> {uiText('workshop.edit.workflow.c9844a')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('details')}>
              <Icon name="Settings" size="sm" /> {uiText('chat.details.6dd94e')}
            </button>
            <button type="button" style={quickLinkStyle} onClick={() => onNavigate('participants')}>
              <Icon name="Agents" size="sm" /> {uiText('components.view.participants.ab3314')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AgencyOverviewSection({ agency, onNavigate }: AgencyOverviewSectionProps) {
  const useStationsQuery = trpc.stationRouter?.queryStationsByLine?.useQuery ?? NOOP_STATIONS_QUERY;
  const useAgentsQuery = trpc.agentRouter?.queryAgentsByProject?.useQuery ?? NOOP_AGENTS_QUERY;

  const stationsQuery = useStationsQuery(agency.id, { enabled: Boolean(agency.id) });
  const agentsQuery = useAgentsQuery({ projectId: agency.projectId ?? '' }, { enabled: Boolean(agency.projectId), staleTime: 30_000 });

  const fallbackSteps = ((agency as AgencyResponse & { steps?: OverviewStepSummary[] }).steps ?? []) as OverviewStepSummary[];
  const steps: OverviewStepSummary[] = stationsQuery.data ?? fallbackSteps;

  return <AgencyOverviewSectionBody agency={agency} onNavigate={onNavigate} steps={steps} agents={agentsQuery.data ?? []} />;
}
