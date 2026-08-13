import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectHarnessPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';

// Task execution and history are intentionally deferred. This leaves the
// project navigation responsive while the active agency is being resolved.
const AgencyKanbanMonitorPane = lazy(() =>
  import('@/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js').then((module) => ({
    default: module.AgencyKanbanMonitorPane,
  })),
);
const AgencyTaskHistoryModal = lazy(() =>
  import('@/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.js').then((module) => ({
    default: module.AgencyTaskHistoryModal,
  })),
);

// --- Context Nav categories ---

type AgencyContext = 'agencies' | 'archived';

const AGENCY_CONTEXTS: ContextNavItem[] = [{ id: 'agencies', label: 'Agências', icon: 'Agency' }];

const ARCHIVED_CONTEXTS: ContextNavItem[] = [{ id: 'archived', label: 'Arquivadas', icon: 'Archive' }];

// --- Styles ---

const mainStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};

const monitorLoadingStyle: CSSProperties = {
  ...emptyStyle,
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
};

// --- Helpers ---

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

// --- Component ---

export function ProjectAgenciesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projectId, scope, isLoading, isProjectLoading, isEntitiesLoading } = useActiveProject();
  const { toast, hideToast } = useToast();
  const { agenciesSidebarHidden } = useWorkspaceChrome();

  const linkedAgencies = scope?.linkedAgencies ?? EMPTY_AGENCIES;
  const [activeContext, setActiveContext] = useState<AgencyContext>('agencies');
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [historyTask, setHistoryTask] = useState<TaskHistorySelection | null>(null);
  const [search, setSearch] = useState('');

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

  // Context nav counts
  const contextsWithCounts = useMemo(
    () =>
      AGENCY_CONTEXTS.map((ctx) => ({
        ...ctx,
        count: ctx.id === 'agencies' ? linkedAgencies.length : undefined,
      })),
    [linkedAgencies.length],
  );

  // Filtered agencies for the explorer
  const filteredAgencies = useMemo(() => {
    if (!search.trim()) return linkedAgencies;
    const term = search.toLowerCase();
    return linkedAgencies.filter((a) => a.name.toLowerCase().includes(term));
  }, [linkedAgencies, search]);

  if (isProjectLoading) {
    return (
      <WorkspaceShell>
        <div style={{ ...mainStyle, alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon="Refresh"
            title="Carregando agências do projeto"
            description="Preparando workflows vinculados ao harness."
            density="fill"
            role="status"
          />
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      {/* Column 1 — Context Nav */}
      <ContextNav
        items={contextsWithCounts}
        footerItems={ARCHIVED_CONTEXTS}
        activeId={activeContext}
        onSelect={(id) => setActiveContext(id as AgencyContext)}
        ariaLabel="Contexto de agências"
      />

      {/* Column 2 — Agency List */}
      {!agenciesSidebarHidden && (
        <ResourceExplorer
          title="Agências"
          icon="Agency"
          count={isEntitiesLoading ? undefined : filteredAgencies.length}
          searchPlaceholder="Buscar agência..."
          search={search}
          onSearchChange={setSearch}
          onCreateClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-agencies' }))}
          createLabel="Vincular agência"
          ariaLabel="Lista de agências do projeto"
        >
          {isEntitiesLoading ? (
            <div style={{ padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 8 }} role="status" aria-label="Carregando agências">
              {[1, 2, 3].map((i) => (
                <div key={i} style={{ height: 40, borderRadius: 6, background: 'var(--lk-bg-2)', animation: 'pulse 1.5s ease-in-out infinite' }} />
              ))}
            </div>
          ) : filteredAgencies.length === 0 && !search.trim() ? (
            <div style={{ padding: '16px 12px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>Nenhuma agência vinculada ao projeto.</div>
          ) : filteredAgencies.length === 0 ? (
            <div style={{ padding: '16px 12px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5 }}>Nenhuma agência encontrada para "{search}".</div>
          ) : (
            filteredAgencies.map((agency) => (
              <ResourceListItem
                key={agency.id}
                id={agency.id}
                name={agency.name}
                description={agency.description}
                isActive={agency.id === activeAgencyId}
                onSelect={handleSelectAgency}
                icon="Agency"
                badges={agency.steps?.length ? [`${agency.steps.length} agentes`] : undefined}
              />
            ))
          )}
        </ResourceExplorer>
      )}

      {/* Column 3 — Content area */}
      <main style={mainStyle} aria-label="Monitoramento de tasks das agências">
        <h1 className="lk-sr-only">Agências · {scope?.project.name ?? 'Projeto'}</h1>
        {isEntitiesLoading && linkedAgencies.length === 0 ? (
          <div style={emptyStyle}>
            <EmptyState icon="Refresh" title="Carregando agências" description="Preparando workflows vinculados ao projeto." density="fill" role="status" />
          </div>
        ) : linkedAgencies.length === 0 ? (
          <div style={emptyStyle}>
            <EmptyState
              icon="Agency"
              title="Nenhuma agência vinculada"
              description="Vincule agências ao projeto no Harness para executar e monitorar tasks aqui."
              density="fill"
              role="status"
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <Button variant="primary" size="sm" leftIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => navigate(projectHarnessPath(projectId))}>
                  Abrir Harness
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  leftIcon={<Icon name="Paperclip" size="sm" />}
                  onClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-agencies' }))}
                >
                  Vincular agência
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Icon name="Tool" size="sm" />}
                  onClick={() => navigate(projectHarnessPath(projectId, { section: 'harness-agencies' }))}
                >
                  Abrir Workshop
                </Button>
              </div>
            </EmptyState>
          </div>
        ) : activeAgencyId ? (
          <Suspense
            fallback={
              <div style={monitorLoadingStyle} role="status">
                Carregando monitoramento da agência…
              </div>
            }
          >
            <AgencyKanbanMonitorPane agencyId={activeAgencyId} projectId={projectId} archived={activeContext === 'archived'} onSelectTask={handleSelectTask} />
          </Suspense>
        ) : (
          <div style={emptyStyle}>
            <EmptyState
              icon="Agency"
              title="Selecione uma agência"
              description="Escolha uma agência na lista para ver o kanban de tasks."
              density="fill"
              role="status"
            />
          </div>
        )}
      </main>

      {historyTask && (
        <Suspense fallback={null}>
          <AgencyTaskHistoryModal
            isOpen
            agencyId={historyTask.agencyId}
            agencyName={historyTask.agencyName}
            taskId={historyTask.taskId}
            taskLabel={historyTask.taskLabel}
            projectId={projectId}
            onClose={() => setHistoryTask(null)}
          />
        </Suspense>
      )}

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </WorkspaceShell>
  );
}
