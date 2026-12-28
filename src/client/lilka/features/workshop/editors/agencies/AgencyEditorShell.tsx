import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgencyConfigPanel } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { t as uiText } from '@/client/lilka/i18n';
import { projectLinesPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import { ResourceEditorShell } from '../../ResourceEditorShell';
import { AGENCY_SECTIONS } from '../../workshop.types';
import { AgencyExecutionsSection } from './AgencyExecutionsSection';
import { AgencyFlowSection } from './AgencyFlowSection';
import { AgencyOverviewSection } from './AgencyOverviewSection';
import { AgencyParticipantsSection } from './AgencyParticipantsSection';
import { AgencyRulesSection } from './AgencyRulesSection';
import { AgencyVariablesSection } from './AgencyVariablesSection';
import { AgencyVersionsSection } from './AgencyVersionsSection';

interface AgencyEditorShellProps {
  agencyId: string;
  section: string;
  onSectionChange: (section: string) => void;
  projectId: string;
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void };
}

export function AgencyEditorShell({ agencyId, section, onSectionChange, projectId, toast: _toast }: AgencyEditorShellProps) {
  const navigate = useNavigate();
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const agencyQuery = trpc.lineRouter.queryLineById.useQuery({ id: agencyId }, { staleTime: 15_000 });
  const agency = agencyQuery.data as AgencyResponse | null | undefined;

  if (agencyQuery.isLoading && !agency) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <InlineStatus icon="Refresh">{uiText('workshop.loading.agency.e2ad03')}</InlineStatus>
      </div>
    );
  }

  if (agencyQuery.isError && !agency) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="X"
          title={uiText('workshop.failed.to.load.agency.868fa7')}
          description={agencyQuery.error?.message ?? uiText('components.try.again.7f7abc')}
          tone="error"
          density="fill"
          actions={[{ label: uiText('components.try.again.04fc24'), onClick: () => void agencyQuery.refetch() }]}
        />
      </div>
    );
  }

  if (!agency || agency.projectId !== projectId) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="Agency"
          title={uiText('console.agency.not.found.e924a6')}
          description={uiText('workshop.the.agency.does.not.belong.to.this.project.or.f0e856')}
          density="fill"
        />
      </div>
    );
  }

  const validSection = AGENCY_SECTIONS.some((s) => s.id === section) ? section : 'flow';
  const hasLiveStationRouter = Boolean(trpc.stationRouter?.queryStationsByLine && trpc.useUtils);

  return (
    <ResourceEditorShell
      resourceType="agencies"
      resourceName={agency.name}
      resourceDescription={agency.description}
      headerMeta={hasLiveStationRouter ? <AgencyHeaderMeta agency={agency} agencyId={agencyId} /> : null}
      sections={AGENCY_SECTIONS}
      activeSection={validSection}
      onSectionChange={onSectionChange}
      headerActions={
        <>
          <Button
            variant="ghost"
            size="sm"
            title={uiText('workshop.open.the.agency.in.work.to.configure.and.start.4ae6c6')}
            onClick={() => navigate(projectLinesPath(projectId, agencyId))}
          >
            {uiText('workshop.open.execution.577b5e')}
          </Button>
          {validSection === 'flow' && hasLiveStationRouter ? (
            <AddStationHeaderButton agencyId={agencyId} projectId={projectId} onCreated={setSelectedStepId} />
          ) : null}
        </>
      }
    >
      <AgencySectionContent
        agency={agency}
        agencyId={agencyId}
        section={validSection}
        onSectionChange={onSectionChange}
        selectedStepId={selectedStepId}
        onSelectStepId={setSelectedStepId}
      />
    </ResourceEditorShell>
  );
}

function AgencyHeaderMeta({ agency, agencyId }: { agency: AgencyResponse; agencyId: string }) {
  const utils = trpc.useUtils();
  const stepsQuery = trpc.stationRouter.queryStationsByLine.useQuery(agencyId, { enabled: Boolean(agencyId) });
  const updateLine = trpc.lineRouter.updateLine.useMutation({
    onSuccess: () => {
      void utils.lineRouter.queryLineById.invalidate({ id: agencyId });
      void utils.stationRouter.queryStationsByLine.invalidate(agencyId);
    },
  });

  if (stepsQuery.data === undefined) return null;

  const topLevelSteps = (stepsQuery.data as StepResponse[]).filter((step) => !step.parentId);
  const continuousLoop = Boolean(agency.continuousLoop);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        marginTop: 6,
        fontSize: 11,
        color: 'var(--lk-fg-3)',
        fontFamily: 'var(--lk-ff-mono)',
        flexWrap: 'wrap',
      }}
    >
      <span>
        {topLevelSteps.length} {uiText('lines.stations.stationsMetaCount')}
      </span>
      <span aria-hidden="true" style={{ opacity: 0.45 }}>
        ·
      </span>
      <button
        type="button"
        onClick={() => updateLine.mutate({ id: agencyId, continuousLoop: !continuousLoop })}
        disabled={updateLine.isPending}
        aria-pressed={continuousLoop}
        title={continuousLoop ? uiText('lines.stations.continuousLoopHint') : uiText('lines.stations.continuousLoopLabel')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '1px 7px',
          borderRadius: 4,
          border: `1px ${continuousLoop ? 'solid' : 'dashed'} var(--lk-border${continuousLoop ? '-strong' : ''})`,
          background: continuousLoop ? 'color-mix(in oklab, var(--lk-fg) 8%, var(--lk-bg))' : 'transparent',
          color: continuousLoop ? 'var(--lk-fg-2)' : 'var(--lk-fg-3)',
          fontFamily: 'var(--lk-ff-mono)',
          fontSize: 11,
          cursor: 'pointer',
        }}
      >
        <span aria-hidden="true">{continuousLoop ? '↩' : '→'}</span>
        <span>{continuousLoop ? uiText('lines.stations.continuousLoopCap') : 'Finite flow'}</span>
      </button>
    </div>
  );
}

function AddStationHeaderButton({ agencyId, projectId, onCreated }: { agencyId: string; projectId: string; onCreated: (stepId: string) => void }) {
  const utils = trpc.useUtils();
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const createStation = trpc.stationRouter.createStation.useMutation({
    onSuccess: (step) => {
      void utils.stationRouter.queryStationsByLine.invalidate(agencyId);
      void utils.lineRouter.queryLineById.invalidate({ id: agencyId });
      onCreated(step.id);
    },
  });
  const agents = (agentsQuery.data ?? []) as AgentResponse[];

  return (
    <Button
      variant="primary"
      size="sm"
      leftIcon={<Icon name="Plus" size="sm" />}
      disabled={createStation.isPending}
      onClick={() =>
        createStation.mutate({
          agencyId,
          name: 'Nova Station',
          description: 'Descreva a responsabilidade desta station.',
          agentId: agents[0]?.id,
          allowedNextStepIds: [],
          maxRetries: 3,
        })
      }
    >
      {uiText('lines.stations.add')}
    </Button>
  );
}

function AgencySectionContent({
  agency,
  agencyId,
  section,
  onSectionChange,
  selectedStepId,
  onSelectStepId,
}: {
  agency: AgencyResponse;
  agencyId: string;
  section: string;
  onSectionChange: (s: string) => void;
  selectedStepId: string | null;
  onSelectStepId: (stepId: string | null) => void;
}) {
  switch (section) {
    case 'overview':
      return <AgencyOverviewSection agency={agency} onNavigate={onSectionChange} />;
    case 'details':
      return <AgencyConfigPanel agencyId={agencyId} variant="embedded" />;
    case 'flow':
      return <AgencyFlowSection agencyId={agencyId} selectedStepId={selectedStepId} onSelectStepId={onSelectStepId} />;
    case 'participants':
      return <AgencyParticipantsSection agency={agency} />;
    case 'variables':
      return <AgencyVariablesSection agency={agency} onNavigate={onSectionChange} />;
    case 'rules':
      return <AgencyRulesSection agency={agency} onNavigate={onSectionChange} />;
    case 'executions':
      return <AgencyExecutionsSection agency={agency} />;
    case 'versions':
      return <AgencyVersionsSection agencyId={agencyId} />;
    default:
      return <AgencyOverviewSection agency={agency} onNavigate={onSectionChange} />;
  }
}
