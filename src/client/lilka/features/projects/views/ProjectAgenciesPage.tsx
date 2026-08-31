import {
  type CSSProperties,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { StepExecutionCardData } from '@/client/lilka/features/console/views/AgenciesView/RunColumn';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { projectHarnessPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';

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
const AGENCIES_LIST_WIDTH_KEY = 'lilka:broker:agenciesListWidth';
const AGENCIES_LIST_MIN_WIDTH = 280;
const TASK_FORM_MIN_WIDTH = 360;
const AGENCIES_LIST_DEFAULT_WIDTH = 420;

export function clampAgenciesListWidth(value: number, containerWidth: number): number {
  const maxWidth = Math.max(AGENCIES_LIST_MIN_WIDTH, containerWidth - TASK_FORM_MIN_WIDTH);
  return Math.min(maxWidth, Math.max(AGENCIES_LIST_MIN_WIDTH, Math.round(value)));
}

function readAgenciesListWidth(): number {
  try {
    return Math.max(AGENCIES_LIST_MIN_WIDTH, Number(localStorage.getItem(AGENCIES_LIST_WIDTH_KEY)) || AGENCIES_LIST_DEFAULT_WIDTH);
  } catch {
    return AGENCIES_LIST_DEFAULT_WIDTH;
  }
}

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

const agencyListStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '8px 8px 10px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const agencyFooterStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  background: 'var(--lk-bg-2)',
  overflowY: 'auto',
};

const managementStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  background: 'var(--lk-bg-2)',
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

export interface ProjectAgenciesPageProps {
  hideContextNav?: boolean;
  archived?: boolean;
  sidebarHeader?: ReactNode;
}

export function ProjectAgenciesPage({ hideContextNav = false, archived, sidebarHeader }: ProjectAgenciesPageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projectId, scope, isProjectLoading, isEntitiesLoading } = useActiveProject();
  const { toast, hideToast } = useToast();
  const { agenciesSidebarHidden } = useWorkspaceChrome();

  const linkedAgencies = scope?.linkedAgencies ?? EMPTY_AGENCIES;
  const [activeContext, setActiveContext] = useState<AgencyContext>('agencies');
  const [activeAgencyId, setActiveAgencyId] = useState<string | null>(null);
  const [monitoringAgencyId, setMonitoringAgencyId] = useState<string | null>(null);
  const [historyTask, setHistoryTask] = useState<TaskHistorySelection | null>(null);
  const [search, setSearch] = useState('');
  const [agenciesListWidth, setAgenciesListWidth] = useState(readAgenciesListWidth);
  const [resizingAgenciesList, setResizingAgenciesList] = useState(false);
  const managementRef = useRef<HTMLElement | null>(null);
  const agenciesResizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const isArchived = archived ?? activeContext === 'archived';

  const resizeContainerWidth = useCallback(() => managementRef.current?.getBoundingClientRect().width ?? window.innerWidth, []);

  useEffect(() => {
    if (!resizingAgenciesList) return;
    const handleMove = (event: PointerEvent) => {
      const start = agenciesResizeStartRef.current;
      if (!start) return;
      setAgenciesListWidth(clampAgenciesListWidth(start.width + event.clientX - start.x, resizeContainerWidth()));
    };
    const handleUp = () => {
      agenciesResizeStartRef.current = null;
      setResizingAgenciesList(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', handleMove);
    document.addEventListener('pointerup', handleUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', handleMove);
      document.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [resizeContainerWidth, resizingAgenciesList]);

  useEffect(() => {
    const handleWindowResize = () => setAgenciesListWidth((current) => clampAgenciesListWidth(current, resizeContainerWidth()));
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [resizeContainerWidth]);

  useEffect(() => {
    if (resizingAgenciesList) return;
    try {
      localStorage.setItem(AGENCIES_LIST_WIDTH_KEY, String(agenciesListWidth));
    } catch {
      /* localStorage may be unavailable */
    }
  }, [agenciesListWidth, resizingAgenciesList]);

  const startAgenciesResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      agenciesResizeStartRef.current = { x: event.clientX, width: agenciesListWidth };
      setResizingAgenciesList(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [agenciesListWidth],
  );

  const resizeAgenciesWithKeyboard = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Home') {
        event.preventDefault();
        setAgenciesListWidth(AGENCIES_LIST_MIN_WIDTH);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setAgenciesListWidth(clampAgenciesListWidth(Number.POSITIVE_INFINITY, resizeContainerWidth()));
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 16 : -16;
      setAgenciesListWidth((current) => clampAgenciesListWidth(current + delta, resizeContainerWidth()));
    },
    [resizeContainerWidth],
  );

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

  useEffect(() => {
    const taskId = searchParams.get('task');
    if (!taskId || !activeAgencyId) return;
    setMonitoringAgencyId(activeAgencyId);
    const agency = linkedAgencies.find((item) => item.id === activeAgencyId);
    setHistoryTask((current) =>
      current?.taskId === taskId
        ? current
        : {
            taskId,
            taskLabel: `Task ${taskId.slice(0, 8)}`,
            agencyId: activeAgencyId,
            agencyName: agency?.name ?? 'Agência',
          },
    );
  }, [activeAgencyId, linkedAgencies, searchParams]);

  const handleSelectAgency = useCallback((agencyId: string) => {
    setActiveAgencyId(agencyId);
    setHistoryTask(null);
  }, []);

  const handleOpenMonitoring = useCallback((agencyId: string) => {
    setActiveAgencyId(agencyId);
    setMonitoringAgencyId(agencyId);
    setHistoryTask(null);
  }, []);

  const handleCloseMonitoring = useCallback(() => {
    setMonitoringAgencyId(null);
    setHistoryTask(null);
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleSelectTask = useCallback(
    (_taskId: string, card: StepExecutionCardData) => {
      if (!monitoringAgencyId) return;
      const agency = linkedAgencies.find((item) => item.id === monitoringAgencyId);
      setHistoryTask({
        taskId: card.taskId,
        taskLabel: card.taskLabel,
        agencyId: monitoringAgencyId,
        agencyName: agency?.name ?? 'Agência',
      });
      const next = new URLSearchParams(searchParams);
      next.set('task', card.taskId);
      setSearchParams(next, { replace: false });
    },
    [linkedAgencies, monitoringAgencyId, searchParams, setSearchParams],
  );

  const handleCloseTaskHistory = useCallback(() => {
    setHistoryTask(null);
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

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
  const monitoringAgency = linkedAgencies.find((agency) => agency.id === monitoringAgencyId) ?? null;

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
      {!hideContextNav && (
        <ContextNav
          items={contextsWithCounts}
          footerItems={ARCHIVED_CONTEXTS}
          activeId={activeContext}
          onSelect={(id) => setActiveContext(id as AgencyContext)}
          ariaLabel="Contexto de agências"
        />
      )}

      {monitoringAgency ? (
        <main style={mainStyle} aria-label="Monitoramento de tasks das agências">
          <div
            style={{
              minHeight: 42,
              padding: '5px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              borderBottom: '1px solid var(--lk-border)',
              flexShrink: 0,
            }}
          >
            <Button variant="ghost" size="sm" onClick={handleCloseMonitoring} leftIcon={<Icon name="ChevL" size="sm" />}>
              Voltar
            </Button>
            <span style={{ fontSize: 12, fontWeight: 650, color: 'var(--lk-fg-2)' }}>Monitoramento · {monitoringAgency.name}</span>
          </div>
          <Suspense
            fallback={
              <div style={monitorLoadingStyle} role="status">
                Carregando monitoramento da agência…
              </div>
            }
          >
            <AgencyKanbanMonitorPane
              agencyId={monitoringAgency.id}
              projectId={projectId}
              archived={isArchived}
              showTaskForm={false}
              onSelectTask={handleSelectTask}
            />
          </Suspense>
        </main>
      ) : (
        <main ref={managementRef} style={managementStyle} aria-label="Agências vinculadas e criação de task">
          {!agenciesSidebarHidden ? (
            <>
              <section
                style={{
                  width: agenciesListWidth,
                  minWidth: AGENCIES_LIST_MIN_WIDTH,
                  flexShrink: 0,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
                aria-label="Agências vinculadas"
              >
                {sidebarHeader ? <div style={{ flexShrink: 0, padding: '10px 10px 4px' }}>{sidebarHeader}</div> : null}
                <div style={{ padding: '10px 10px 4px', fontSize: 12, fontWeight: 700 }}>Agências vinculadas</div>
                <div style={{ position: 'relative', margin: '4px 8px 2px' }}>
                  <Icon
                    name="Search"
                    size="sm"
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }}
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar agência"
                    aria-label="Buscar agência"
                    style={{ ...inputStyle, paddingLeft: 32, width: '100%', boxSizing: 'border-box', fontSize: 12 }}
                  />
                </div>
                <div style={agencyListStyle} role="listbox" aria-label="Agências vinculadas">
                  {isEntitiesLoading ? (
                    <div style={{ padding: '8px 4px', display: 'flex', flexDirection: 'column', gap: 8 }} role="status" aria-label="Carregando agências">
                      {[1, 2, 3].map((i) => (
                        <div key={i} style={{ height: 40, borderRadius: 6, background: 'var(--lk-bg-3)', animation: 'pulse 1.5s ease-in-out infinite' }} />
                      ))}
                    </div>
                  ) : filteredAgencies.length === 0 && !search.trim() ? (
                    <div style={{ padding: '18px 10px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5, textAlign: 'center' }}>
                      Nenhuma agência vinculada ao projeto.
                    </div>
                  ) : filteredAgencies.length === 0 ? (
                    <div style={{ padding: '18px 10px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.5, textAlign: 'center' }}>
                      Nenhuma agência encontrada para "{search}".
                    </div>
                  ) : (
                    filteredAgencies.map((agency) => (
                      <div
                        key={agency.id}
                        style={{ width: '100%', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 44px', gap: 4, alignItems: 'center' }}
                      >
                        <ResourceListItem
                          id={agency.id}
                          name={agency.name}
                          description={agency.description}
                          isActive={agency.id === activeAgencyId}
                          onSelect={handleSelectAgency}
                          icon="Agency"
                          badges={agency.steps?.length ? [`${agency.steps.length} agentes`] : undefined}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          onClick={() => handleOpenMonitoring(agency.id)}
                          aria-label={`Ver monitoramento de ${agency.name}`}
                          title="Ver monitoramento"
                        >
                          <Icon name="Eye" size="sm" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </section>
              {/* biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role. */}
              <div
                role="separator"
                tabIndex={0}
                aria-label="Redimensionar lista de agências e criação de task"
                aria-orientation="vertical"
                aria-valuemin={AGENCIES_LIST_MIN_WIDTH}
                aria-valuemax={Math.max(AGENCIES_LIST_MIN_WIDTH, resizeContainerWidth() - TASK_FORM_MIN_WIDTH)}
                aria-valuenow={agenciesListWidth}
                aria-valuetext={`${agenciesListWidth} pixels para a lista de agências`}
                onPointerDown={startAgenciesResize}
                onKeyDown={resizeAgenciesWithKeyboard}
                style={{
                  width: 10,
                  marginInline: -5,
                  flexShrink: 0,
                  zIndex: 5,
                  cursor: 'col-resize',
                  background: resizingAgenciesList
                    ? 'linear-gradient(to right, transparent 4px, var(--lk-accent) 4px, var(--lk-accent) 6px, transparent 6px)'
                    : 'linear-gradient(to right, transparent 4px, var(--lk-border) 4px, var(--lk-border) 5px, transparent 5px)',
                }}
              />
            </>
          ) : null}
          <section
            style={{ ...agencyFooterStyle, minWidth: agenciesSidebarHidden ? 0 : TASK_FORM_MIN_WIDTH }}
            aria-label="Criar task para a agência selecionada"
          >
            {activeAgencyId && !isArchived ? (
              <label style={{ display: 'grid', gap: 4, width: '100%' }}>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--lk-fg-3)' }}>Agência</span>
                <select
                  value={activeAgencyId}
                  onChange={(event) => handleSelectAgency(event.target.value)}
                  aria-label="Agência que executará a task"
                  style={{ ...inputStyle, width: '100%' }}
                >
                  {linkedAgencies.map((agency) => (
                    <option key={agency.id} value={agency.id}>
                      {agency.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <h1 style={{ margin: 0, fontSize: 15 }}>Criar task</h1>
            )}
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
            ) : activeAgencyId && !isArchived ? (
              <AgencyTaskCreateForm key={activeAgencyId} agencyId={activeAgencyId} projectId={projectId} sidebarDock />
            ) : isArchived ? (
              <EmptyState
                icon="Archive"
                title="Tasks arquivadas"
                description="Use o olho de uma agência para abrir seu monitoramento arquivado."
                density="fill"
              />
            ) : (
              <div style={emptyStyle}>
                <EmptyState
                  icon="Agency"
                  title="Selecione uma agência"
                  description="Escolha uma agência na lista para criar uma task."
                  density="fill"
                  role="status"
                />
              </div>
            )}
          </section>
        </main>
      )}

      {historyTask && (
        <Suspense fallback={null}>
          <AgencyTaskHistoryModal
            isOpen
            agencyId={historyTask.agencyId}
            agencyName={historyTask.agencyName}
            taskId={historyTask.taskId}
            taskLabel={historyTask.taskLabel}
            projectId={projectId}
            onClose={handleCloseTaskHistory}
          />
        </Suspense>
      )}

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </WorkspaceShell>
  );
}
