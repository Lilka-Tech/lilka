import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { AgencyConfigPanel } from '@/client/lilka/features/chat/components/AgencyConfigDrawer';
import { trpc } from '@/client/lilka/service';
import type { AgencyResponse } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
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

export function AgencyEditorShell({ agencyId, section, onSectionChange, projectId: _projectId, toast: _toast }: AgencyEditorShellProps) {
  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery({ id: agencyId }, { staleTime: 15_000 });
  const agency = agencyQuery.data as AgencyResponse | null | undefined;

  if (agencyQuery.isLoading && !agency) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <InlineStatus icon="Refresh">Carregando agência...</InlineStatus>
      </div>
    );
  }

  if (agencyQuery.isError && !agency) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState
          icon="X"
          title="Erro ao carregar agência"
          description={agencyQuery.error?.message ?? 'Tente novamente.'}
          tone="error"
          density="fill"
          actions={[{ label: 'Tentar novamente', onClick: () => void agencyQuery.refetch() }]}
        />
      </div>
    );
  }

  if (!agency) {
    return (
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--lk-bg-2)' }}>
        <EmptyState icon="Agency" title="Agência não encontrada" description="A agência pode ter sido removida." density="fill" />
      </div>
    );
  }

  const validSection = AGENCY_SECTIONS.some((s) => s.id === section) ? section : 'flow';

  return (
    <ResourceEditorShell
      resourceType="agencies"
      resourceName={agency.name}
      resourceDescription={agency.description}
      sections={AGENCY_SECTIONS}
      activeSection={validSection}
      onSectionChange={onSectionChange}
    >
      <AgencySectionContent agency={agency} agencyId={agencyId} section={validSection} onSectionChange={onSectionChange} />
    </ResourceEditorShell>
  );
}

function AgencySectionContent({
  agency,
  agencyId,
  section,
  onSectionChange,
}: {
  agency: AgencyResponse;
  agencyId: string;
  section: string;
  onSectionChange: (s: string) => void;
}) {
  switch (section) {
    case 'overview':
      return <AgencyOverviewSection agency={agency} onNavigate={onSectionChange} />;
    case 'details':
      return <AgencyConfigPanel agencyId={agencyId} variant="embedded" />;
    case 'flow':
      return <AgencyFlowSection agencyId={agencyId} />;
    case 'participants':
      return <AgencyParticipantsSection agency={agency} />;
    case 'variables':
      return <AgencyVariablesSection agency={agency} />;
    case 'rules':
      return <AgencyRulesSection agency={agency} />;
    case 'executions':
      return <AgencyExecutionsSection agency={agency} />;
    case 'versions':
      return <AgencyVersionsSection agencyId={agencyId} />;
    default:
      return <AgencyOverviewSection agency={agency} onNavigate={onSectionChange} />;
  }
}
