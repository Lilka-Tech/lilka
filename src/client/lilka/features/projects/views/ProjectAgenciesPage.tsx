import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { AgencyKanbanMonitorPane } from '@/client/lilka/features/projects/components/AgencyKanbanMonitorPane';
import { AgencyTaskHistoryModal } from '@/client/lilka/features/projects/components/AgencyTaskHistoryModal';
import { ProjectAgenciesSidebar } from '@/client/lilka/features/projects/components/ProjectAgenciesSidebar';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectHarnessPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
};

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

interface TaskHistorySelection {
  taskId: string;
  taskLabel: string;
  agencyId: string;
  agencyName: string;
}

const EMPTY_AGENCIES: never[] = [];

function activeAgencyStorageKey(projectId: string): string {
  return `lilka:project:${projectId}:activeAgency`;
}

function readStoredActiveAgency(projectId: string): string | null {
  try {
    const stored = sessionStorage.getItem(activeAgencyStorageKey(projectId));
    return stored?.trim() ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredActiveAgency(projectId: string, agencyId: string): void {
  try {
    sessionStorage.setItem(activeAgencyStorageKey(projectId), agencyId);
  } catch {
    /* sessionStorage unavailable */
  }
}

export function ProjectAgenciesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projectId, scope, isLoading } = useActiveProject();
  const { agenciesSidebarHidden } = useWorkspaceChrome();
  const { toast, hideToast } = useToast();

  const linkedAgencies = scope?.linkedAgencies ?? EMPTY_AGENCIES;
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [historyTask, setHistoryTask] = useState<TaskHistorySelection | null>(null);

  // Stable ID list to avoid re-triggering effects when the array reference changes
  // but the actual agency IDs haven't changed.
  const linkedAgencyIdsKey = linkedAgencies.map((a) => a.id).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentionally keyed on stringified IDs for stability
  const linkedAgencyIds = useMemo(() => linkedAgencies.map((a) => a.id), [linkedAgencyIdsKey]);

  // Keep refs for values we need to read in effects without depending on them.
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const linkedAgenciesRef = useRef(linkedAgencies);
  linkedAgenciesRef.current = linkedAgencies;

  // Single effect: resolve which agency should be active based on URL, storage,
  // or fallback — only when the available set of agencies or the project changes.
  useEffect(() => {
    const agencies = linkedAgenciesRef.current;
    const requestedAgencyId = searchParamsRef.current.get('agency');

    if (requestedAgencyId && linkedAgencyIds.includes(requestedAgencyId)) {
      setActiveAgencyId(requestedAgencyId);
      return;
    }

    if (linkedAgencyIds.length === 0) {
      setActiveAgencyId(null);
      return;
    }

    const stored = readStoredActiveAgency(projectId);
    if (stored && linkedAgencyIds.includes(stored)) {
      setActiveAgencyId(stored);
      return;
    }

    setActiveAgencyId(agencies[0]?.id ?? null);
  }, [linkedAgencyIds, projectId]);

  // Sync local state → URL when activeAgencyId changes.
  useEffect(() => {
    if (!activeAgencyId) return;
    writeStoredActiveAgency(projectId, activeAgencyId);
    const current = searchParamsRef.current.get('agency');
    if (current === activeAgencyId) return;
    const next = new URLSearchParams(searchParamsRef.current);
    next.set('agency', activeAgencyId);
    setSearchParams(next, { replace: true });
  }, [activeAgencyId, projectId, setSearchParams]);

  const handleSelectAgency = useCallback((agencyId: string) => {
    setActiveAgencyId(agencyId);
    setHistoryTask(null);
  }, []);

  const handleSelectTask = useCallback(
    (_taskId: string, card: StepExecutionCardData) => {
      if (!activeAgencyId) return;
      const agency = linkedAgencies.find((item) => item.id === activeAgencyId);
      setHistoryTask({
        taskId: card.taskId,
        taskLabel: card.taskLabel,
        agencyId: activeAgencyId,
        agencyName: agency?.name ?? 'Agência',
      });
    },
    [activeAgencyId, linkedAgencies],
  );

  const sidebarAgencies = useMemo(() => linkedAgencies.map((agency) => ({ id: agency.id, name: agency.name })), [linkedAgencies]);

  if (isLoading) {
    return (
      <div style={{ ...rootStyle, alignItems: 'center', justifyContent: 'center' }}>
        <EmptyState
          icon="Refresh"
          title="Carregando agências do projeto"
          description="Preparando workflows vinculados ao harness."
          density="fill"
          role="status"
        />
      </div>
    );
  }

  return (
    <div style={rootStyle}>
      {!agenciesSidebarHidden && (
        <WorkspaceSidebar
          title="Agências"
          icon="Agency"
          ariaLabel="Agências do projeto"
          hideHeader
          hideCollapseToggle
          width={320}
          minWidth={280}
          maxWidth={560}
        >
          <ProjectAgenciesSidebar agencies={sidebarAgencies} activeAgencyId={activeAgencyId} onSelectAgency={handleSelectAgency} />
        </WorkspaceSidebar>
      )}

      <main style={mainStyle} aria-label="Monitoramento de tasks das agências">
        <h1 className="lk-sr-only">Agências · {scope?.project.name ?? 'Projeto'}</h1>
        {linkedAgencies.length === 0 ? (
          <div style={emptyStyle}>
            <EmptyState
              icon="Agency"
              title="Nenhuma agência vinculada"
              description="Vincule agências ao projeto no Harness para executar e monitorar tasks aqui."
              density="fill"
              role="status"
            >
              <Button variant="primary" size="sm" leftIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => navigate(projectHarnessPath(projectId))}>
                Abrir Harness
              </Button>
            </EmptyState>
          </div>
        ) : activeAgencyId ? (
          <AgencyKanbanMonitorPane agencyId={activeAgencyId} projectId={projectId} onSelectTask={handleSelectTask} />
        ) : (
          <div style={emptyStyle}>
            <EmptyState
              icon="Agency"
              title="Selecione uma agência"
              description="Escolha uma agência na sidebar para ver o kanban de tasks."
              density="fill"
              role="status"
            />
          </div>
        )}
      </main>

      <AgencyTaskHistoryModal
        isOpen={Boolean(historyTask)}
        agencyId={historyTask?.agencyId ?? ''}
        agencyName={historyTask?.agencyName}
        taskId={historyTask?.taskId ?? ''}
        taskLabel={historyTask?.taskLabel}
        projectId={projectId}
        onClose={() => setHistoryTask(null)}
      />

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}
