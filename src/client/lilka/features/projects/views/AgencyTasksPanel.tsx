import { lazy, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Dot } from '@/client/lilka/components/atoms/Dot';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { getStatusDotPresentation } from '@/client/lilka/components/molecules/StatusChip';
import { useOptionalAppToast } from '@/client/lilka/components/molecules/Toast/ToastProvider';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { ActionMenu, type ActionMenuItem } from '@/client/lilka/features/chat/components/ActionMenu';
import { editorPinnedTabStyle, editorTabStyle } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { mapTaskStatus, type TaskLike, taskLabel, toShortId, toStartedLabel } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t } from '@/client/lilka/i18n';
import { WORK_NEW_AGENCY_TASK_EVENT } from '@/client/lilka/lib/events';
import { projectHarnessPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import styles from './AgencyTasksPanel.module.css';
import { useWorkPanelTabBarDock, WorkPanelTabBarPortal } from './WorkPanelTabBarPortal';
import { WorkSidePanelFooter } from './WorkSidePanelFooter';

const AgencyKanbanMonitorPane = lazy(() =>
  import('../components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.js').then((module) => ({
    default: module.AgencyKanbanMonitorPane,
  })),
);

const AgencyConversationExecutionPanel = lazy(() =>
  import('@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.js').then((module) => ({
    default: module.AgencyConversationExecutionPanel,
  })),
);

export const LINES_LIST_TAB_KEY = '__lines_list__';

type LineTabItem =
  | {
      key: string;
      kind: 'line';
      agencyId: string;
      label: string;
      initialTab: 'stations' | 'tasks';
      initialCreateOpen: boolean;
      createRequestKey: number;
    }
  | {
      key: string;
      kind: 'task';
      agencyId: string;
      agencyName: string;
      taskId: string;
      label: string;
    };

type LineRowAction = 'open' | 'new-task' | 'copy-id' | 'edit';
type TaskRowAction = 'open' | 'copy-id';

export interface AgencyTasksPanelProps {
  visible?: boolean;
  listResetKey?: number;
  defaultAgencyId?: string | null;
}

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
}

function lineTabKey(agencyId: string): string {
  return `line:${agencyId}`;
}

function taskTabKey(agencyId: string, taskId: string): string {
  return `task:${agencyId}:${taskId}`;
}

export function AgencyTasksPanel({ visible = true, listResetKey = 0, defaultAgencyId }: AgencyTasksPanelProps) {
  const { scope } = useActiveProject();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openTabs, setOpenTabs] = useState<LineTabItem[]>([]);
  const [activeTabKey, setActiveTabKey] = useState<string>(LINES_LIST_TAB_KEY);
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<Record<string, boolean>>({});
  const lastConsumedDeepLinkRef = useRef<string | null>(null);

  const query = normalizeSearch(search);
  const agencies = useMemo(() => {
    const raw = scope?.linkedAgencies ?? [];
    const seen = new Set<string>();
    return raw.filter((agency) => {
      if (seen.has(agency.id)) return false;
      seen.add(agency.id);
      return true;
    });
  }, [scope?.linkedAgencies]);
  const projectId = scope?.projectId ?? '';
  const agencyNameById = useMemo(() => new Map(agencies.map((agency) => [agency.id, agency.name])), [agencies]);

  const onMatchChange = useCallback((agencyId: string, hasMatches: boolean) => {
    setMatches((previous) => (previous[agencyId] === hasMatches ? previous : { ...previous, [agencyId]: hasMatches }));
  }, []);

  const clearLineUrlParams = useCallback(() => {
    if (!searchParams.has('view') && !searchParams.has('agency') && !searchParams.has('task')) return;
    if (searchParams.get('view') && searchParams.get('view') !== 'agencies') return;
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    next.delete('agency');
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const openLineTab = useCallback(
    (agencyId: string, options?: { tab?: 'stations' | 'tasks'; createTask?: boolean }) => {
      const label = agencyNameById.get(agencyId) ?? t('components.agency.0a20ba');
      const key = lineTabKey(agencyId);
      setOpenTabs((current) => {
        const existing = current.find((item) => item.key === key);
        if (existing && existing.kind === 'line') {
          if (!options?.createTask) return current;
          return current.map((item) =>
            item.key === key && item.kind === 'line'
              ? {
                  ...item,
                  label,
                  initialTab: 'tasks',
                  initialCreateOpen: true,
                  createRequestKey: item.createRequestKey + 1,
                }
              : item,
          );
        }
        return [
          ...current,
          {
            key,
            kind: 'line',
            agencyId,
            label,
            initialTab: options?.createTask ? 'tasks' : (options?.tab ?? 'stations'),
            initialCreateOpen: Boolean(options?.createTask),
            createRequestKey: options?.createTask ? 1 : 0,
          },
        ];
      });
      setActiveTabKey(key);
    },
    [agencyNameById],
  );

  const openTaskTab = useCallback(
    (agencyId: string, taskId: string, label?: string) => {
      const agencyName = agencyNameById.get(agencyId) ?? t('components.agency.0a20ba');
      const key = taskTabKey(agencyId, taskId);
      const resolvedLabel = label?.trim() || `${agencyName} · ${toShortId(taskId)}`;
      setOpenTabs((current) => {
        const existing = current.find((item) => item.key === key);
        if (existing) {
          if (label?.trim() && existing.label !== resolvedLabel) {
            return current.map((item) => (item.key === key ? { ...item, label: resolvedLabel } : item));
          }
          return current;
        }
        return [
          ...current,
          {
            key,
            kind: 'task',
            agencyId,
            agencyName,
            taskId,
            label: resolvedLabel,
          },
        ];
      });
      setActiveTabKey(key);
    },
    [agencyNameById],
  );

  const closeTabByKey = useCallback(
    (key: string) => {
      setOpenTabs((current) => {
        const index = current.findIndex((item) => item.key === key);
        if (index === -1) return current;
        const next = current.filter((item) => item.key !== key);
        setActiveTabKey((active) => {
          if (active !== key) return active;
          const fallback = next[Math.max(0, index - 1)]?.key ?? next[0]?.key ?? LINES_LIST_TAB_KEY;
          if (fallback === LINES_LIST_TAB_KEY) clearLineUrlParams();
          return fallback;
        });
        return next;
      });
    },
    [clearLineUrlParams],
  );

  const handleCloseTab = useCallback(
    (event: MouseEvent, key: string) => {
      event.stopPropagation();
      closeTabByKey(key);
    },
    [closeTabByKey],
  );

  useEffect(() => {
    if (listResetKey <= 0) return;
    setActiveTabKey(LINES_LIST_TAB_KEY);
    clearLineUrlParams();
  }, [clearLineUrlParams, listResetKey]);

  // Keep labels synchronized when linked agencies load or rename.
  useEffect(() => {
    if (agencies.length === 0) return;
    setOpenTabs((current) =>
      current.map((item) => {
        const nextName = agencyNameById.get(item.agencyId);
        if (!nextName) return item;
        if (item.kind === 'line' && item.label !== nextName) return { ...item, label: nextName };
        if (item.kind === 'task' && item.agencyName !== nextName) return { ...item, agencyName: nextName };
        return item;
      }),
    );
  }, [agencies.length, agencyNameById]);

  // Honor external deep links (?view=agencies&agency=<id>[&task=<id>]) by
  // opening the target tab inside the right side panel while keeping Chat open.
  const requestedView = searchParams.get('view');
  const requestedAgency = searchParams.get('agency');
  const requestedTask = searchParams.get('task');
  useEffect(() => {
    if (!requestedAgency && !requestedTask) {
      lastConsumedDeepLinkRef.current = null;
      return;
    }
    if (requestedView !== 'agencies' && !requestedTask) return;
    const resolvedAgencyId =
      requestedAgency && agencies.some((agency) => agency.id === requestedAgency) ? requestedAgency : (agencies[0]?.id ?? requestedAgency);
    if (!resolvedAgencyId) return;
    const signature = `${resolvedAgencyId}:${requestedTask ?? ''}`;
    if (lastConsumedDeepLinkRef.current === signature) return;
    lastConsumedDeepLinkRef.current = signature;
    if (requestedTask) {
      openTaskTab(resolvedAgencyId, requestedTask);
    } else {
      openLineTab(resolvedAgencyId);
    }
  }, [agencies, openLineTab, openTaskTab, requestedAgency, requestedTask, requestedView]);

  // Ctrl+T while on the Lines list opens the default line directly into Tasks -> New task.
  useEffect(() => {
    if (!visible) return;
    const fallbackAgencyId = defaultAgencyId ?? agencies[0]?.id ?? null;
    const onNewTask = () => {
      const currentTab = openTabs.find((tab) => tab.key === activeTabKey);
      if (currentTab?.kind === 'line') return; // Handled directly by active AgencyKanbanMonitorPane.
      const targetAgencyId = currentTab?.kind === 'task' ? currentTab.agencyId : fallbackAgencyId;
      if (targetAgencyId) openLineTab(targetAgencyId, { tab: 'tasks', createTask: true });
    };
    window.addEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
    return () => window.removeEventListener(WORK_NEW_AGENCY_TASK_EVENT, onNewTask);
  }, [activeTabKey, agencies, defaultAgencyId, openLineTab, openTabs, visible]);

  const handleTabKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, key: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setActiveTabKey(key);
    }
  }, []);

  const showList = activeTabKey === LINES_LIST_TAB_KEY || !openTabs.some((tab) => tab.key === activeTabKey);
  const { docked: tabsDocked } = useWorkPanelTabBarDock('tasks', visible);

  if (!scope) return null;

  const pinnedListTab = (
    <div
      role="tab"
      aria-selected={showList}
      tabIndex={visible ? 0 : -1}
      title={t('work.agencyTasks')}
      aria-label={t('work.agencyTasks')}
      data-lines-list-tab="true"
      className="lk-browser-tab lk-browser-tab--pinned"
      onClick={() => {
        setActiveTabKey(LINES_LIST_TAB_KEY);
        clearLineUrlParams();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setActiveTabKey(LINES_LIST_TAB_KEY);
          clearLineUrlParams();
        }
      }}
      style={editorPinnedTabStyle(showList, tabsDocked)}
    >
      <Icon name="Agency" size="sm" className={showList ? `${styles.pinnedIcon} ${styles.pinnedIconSelected}` : styles.pinnedIcon} />
    </div>
  );

  return (
    <Stack
      data-work-surface="agency"
      data-lines-mode={showList ? 'list' : 'detail'}
      aria-label={t('work.agencyTasks')}
      aria-hidden={!visible}
      as="section"
      className={styles.workSurface}
    >
      <WorkPanelTabBarPortal dockView="tasks" dockActive={visible} pinnedTab={pinnedListTab} ariaLabel={t('work.agencyTasks')}>
        {openTabs.map((tab) => {
          const selected = !showList && activeTabKey === tab.key;
          return (
            <div
              key={tab.key}
              role="tab"
              aria-selected={selected}
              tabIndex={visible ? 0 : -1}
              title={tab.label}
              data-line-tab={tab.key}
              className="lk-browser-tab"
              onClick={() => setActiveTabKey(tab.key)}
              onKeyDown={(event) => handleTabKeyDown(event, tab.key)}
              style={editorTabStyle(selected, false, tabsDocked)}
            >
              <Icon
                name={tab.kind === 'line' ? 'Agency' : 'Play'}
                size="sm"
                className={selected ? `${styles.tabIcon} ${styles.tabIconSelected}` : styles.tabIcon}
              />
              <span className={styles.tabLabel}>{tab.label}</span>
              <button
                type="button"
                className={`lk-browser-tab__close ${styles.tabCloseBtn}`}
                aria-label={t('projects.close.030ba4', { value0: tab.label })}
                onClick={(event) => handleCloseTab(event, tab.key)}
              >
                <Icon name="X" size="sm" className={styles.icon10} />
              </button>
            </div>
          );
        })}
      </WorkPanelTabBarPortal>

      <div className={styles.listSection} style={{ display: showList ? 'flex' : 'none' }} data-lines-list-view="true" aria-hidden={!showList}>
        <div className={`lk-chat-sidebar-list ${styles.listScroll}`} aria-live="polite">
          {agencies.length > 0 ? <div className={styles.sectionHeader}>{t('lines.list.heading')}</div> : null}
          {query && agencies.length > 0 && agencies.every((agency) => matches[agency.id] === false) ? (
            <p role="status" className={styles.statusText}>
              {t('work.noMatchingTasks')}
            </p>
          ) : null}
          {agencies.length > 0 ? (
            <ul className={styles.lineList} aria-label={t('lines.list.heading')}>
              {agencies.map((agency) => (
                <LineListItem
                  key={`${projectId}:${agency.id}`}
                  agencyId={agency.id}
                  agencyName={agency.name}
                  projectId={projectId}
                  visible={visible && showList}
                  query={query}
                  isLineTabOpen={openTabs.some((tab) => tab.kind === 'line' && tab.agencyId === agency.id)}
                  activeTabKey={activeTabKey}
                  onMatchChange={onMatchChange}
                  onOpenLine={() => openLineTab(agency.id)}
                  onNewTask={() => openLineTab(agency.id, { tab: 'tasks', createTask: true })}
                  onEditLine={() =>
                    navigate(
                      projectHarnessPath(projectId, {
                        section: 'harness-lines',
                      }),
                    )
                  }
                  onOpenTask={(taskId, label) => openTaskTab(agency.id, taskId, label)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState icon="Agency" density="inline" role="status" title={t('work.noAgencies')} />
          )}
        </div>
        <WorkSidePanelFooter className="lk-chat-sidebar-footer">
          <div className={styles.searchWrap}>
            <Icon name="Search" size="sm" className={styles.searchIcon} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setSearch('');
              }}
              placeholder={t('lines.list.search')}
              aria-label={t('lines.list.search')}
              style={{
                ...inputStyle,
                height: 30,
                minHeight: 30,
                padding: '0 8px 0 28px',
                fontSize: 12,
                borderRadius: 6,
              }}
            />
          </div>
        </WorkSidePanelFooter>
      </div>

      {openTabs.map((tab) => {
        const isTabVisible = !showList && activeTabKey === tab.key;
        return (
          <div key={tab.key} className={styles.detailViewport} style={{ display: isTabVisible ? 'flex' : 'none' }} data-line-detail-tab={tab.key}>
            <Suspense
              fallback={
                <div className={styles.detailLoading} role="status">
                  {t('projects.loading.agency.workflow.015530')}
                </div>
              }
            >
              {tab.kind === 'line' ? (
                <AgencyKanbanMonitorPane
                  agencyId={tab.agencyId}
                  projectId={projectId}
                  initialTab={tab.initialTab}
                  initialCreateOpen={tab.initialCreateOpen}
                  createRequestKey={tab.createRequestKey}
                  active={visible && isTabVisible}
                  hideCreateButton
                  onSelectTask={(taskId, card) => openTaskTab(tab.agencyId, taskId, card.taskLabel)}
                />
              ) : (
                <AgencyConversationExecutionPanel
                  agencyId={tab.agencyId}
                  agencyName={tab.agencyName}
                  linkedTaskId={tab.taskId}
                  projectId={projectId}
                  onViewLine={() => openLineTab(tab.agencyId)}
                  onTaskDeleted={() => closeTabByKey(tab.key)}
                />
              )}
            </Suspense>
          </div>
        );
      })}
    </Stack>
  );
}

function lineRowActionItems(): ActionMenuItem<LineRowAction>[] {
  return [
    { action: 'open', label: t('lines.list.openLine') },
    { action: 'new-task', label: t('work.newTask') },
    { action: 'copy-id', label: t('lines.list.copyId'), separatorBefore: true },
    { action: 'edit', label: t('lines.list.editLine'), separatorBefore: true },
  ];
}

function taskRowActionItems(): ActionMenuItem<TaskRowAction>[] {
  return [
    { action: 'open', label: t('tasks.list.openTask') },
    { action: 'copy-id', label: t('tasks.list.copyId'), separatorBefore: true },
  ];
}

function TaskListItemRow({
  task,
  agencyName,
  selected,
  onOpenTask,
  onCopyId,
}: {
  task: TaskLike;
  agencyName: string;
  selected: boolean;
  onOpenTask: (taskId: string, label: string) => void;
  onCopyId: (taskId: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextMenuPoint, setContextMenuPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const dotMeta = getStatusDotPresentation(mapTaskStatus(task.status));
  const label = taskLabel(task, agencyName);
  const started = toStartedLabel(task.createdAt);

  const handleTaskAction = (action: TaskRowAction) => {
    if (action === 'open') onOpenTask(task.id, label);
    else if (action === 'copy-id') onCopyId(task.id);
  };

  return (
    <div
      className={styles.dropdownTaskRow}
      data-task-id={task.id}
      data-selected={selected ? 'true' : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenuPoint({ x: event.clientX, y: event.clientY });
        setMenuOpen(true);
      }}
    >
      <button
        type="button"
        className={styles.dropdownTaskBtn}
        data-task-id={task.id}
        data-selected={selected ? 'true' : undefined}
        aria-label={label}
        title={`${label} · ${started}`}
        onClick={() => onOpenTask(task.id, label)}
      >
        <Dot status={dotMeta.status} ariaLabel={dotMeta.ariaLabel} className={styles.taskDot} />
        <span className={styles.taskLabel}>{label}</span>
        <span className={styles.taskMeta}>
          <span className={styles.taskTime}>{started}</span>
          <span className={styles.taskId}>{toShortId(task.id)}</span>
        </span>
      </button>
      <ActionMenu
        items={taskRowActionItems()}
        minWidth={190}
        onAction={handleTaskAction}
        externalOpen={menuOpen}
        externalAnchorPoint={contextMenuPoint}
        onOpenChange={(nextOpen) => {
          setMenuOpen(nextOpen);
          if (!nextOpen) setContextMenuPoint(null);
        }}
        ariaLabel={t('tasks.list.moreActions', { name: label })}
        trigger={(open, toggle) => (
          <div className="lk-conversation-row__menu" data-open={open ? 'true' : undefined}>
            <button
              type="button"
              className="lk-conversation-row__more"
              aria-label={t('tasks.list.moreActions', { name: label })}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={(event) => {
                event.stopPropagation();
                toggle();
              }}
            >
              <Icon name="Dots" size="sm" />
            </button>
          </div>
        )}
      />
    </div>
  );
}

function LineListItem({
  agencyId,
  agencyName,
  projectId,
  visible,
  query,
  isLineTabOpen,
  activeTabKey,
  onMatchChange,
  onOpenLine,
  onNewTask,
  onEditLine,
  onOpenTask,
}: {
  agencyId: string;
  agencyName: string;
  projectId: string;
  visible: boolean;
  query: string;
  isLineTabOpen: boolean;
  activeTabKey: string;
  onMatchChange: (agencyId: string, hasMatches: boolean) => void;
  onOpenLine: () => void;
  onNewTask: () => void;
  onEditLine: () => void;
  onOpenTask: (taskId: string, label: string) => void;
}) {
  const toast = useOptionalAppToast();
  const [expanded, setExpanded] = useState(false);
  const [lineMenuOpen, setLineMenuOpen] = useState(false);
  const [lineContextMenuPoint, setLineContextMenuPoint] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const tasksQuery = trpc.taskRouter.queryTasks.useQuery(
    { projectId, agencyId },
    {
      enabled: visible,
      refetchInterval: visible ? (expanded ? 10_000 : 30_000) : false,
    },
  );

  const tasks = useMemo(() => {
    const seen = new Set<string>();
    return ((tasksQuery.data ?? []) as unknown as TaskLike[]).filter((task) => {
      if (task.projectId !== projectId || task.agencyId !== agencyId || seen.has(task.id)) return false;
      seen.add(task.id);
      return true;
    });
  }, [agencyId, projectId, tasksQuery.data]);
  const agencyMatches = !query || normalizeSearch(agencyName).includes(query);
  const visibleTasks = useMemo(
    () => (query ? tasks.filter((task) => agencyMatches || normalizeSearch(task.input ?? '').includes(query)) : tasks),
    [agencyMatches, query, tasks],
  );
  const hasRunningTask = useMemo(() => tasks.some((task) => task.status === 'running' || task.status === 'pending'), [tasks]);
  const hasTaskSearchHit = Boolean(query) && !agencyMatches && visibleTasks.length > 0;
  const hasMatches = agencyMatches || visibleTasks.length > 0;
  const showExpanded = expanded || hasTaskSearchHit;

  useEffect(() => {
    onMatchChange(agencyId, hasMatches || tasksQuery.isLoading || Boolean(tasksQuery.error));
  }, [agencyId, hasMatches, onMatchChange, tasksQuery.error, tasksQuery.isLoading]);

  const handleRowAction = (action: LineRowAction) => {
    if (action === 'open') onOpenLine();
    else if (action === 'new-task') onNewTask();
    else if (action === 'copy-id') {
      void navigator.clipboard?.writeText(agencyId).then(
        () => toast?.success(t('lines.list.copyIdSuccess')),
        () => toast?.error(t('common.copyError')),
      );
    } else if (action === 'edit') onEditLine();
  };

  const handleCopyTaskId = (taskId: string) => {
    void navigator.clipboard?.writeText(taskId).then(
      () => toast?.success(t('tasks.list.copyIdSuccess')),
      () => toast?.error(t('common.copyError')),
    );
  };

  if (query && !hasMatches && !tasksQuery.isLoading && !tasksQuery.error) {
    return null;
  }

  return (
    <li
      className={`lk-conversation-row ${styles.lineRow}`}
      data-line-id={agencyId}
      data-selected={isLineTabOpen ? 'true' : undefined}
      data-running={hasRunningTask}
      onContextMenu={(event) => {
        event.preventDefault();
        setLineContextMenuPoint({ x: event.clientX, y: event.clientY });
        setLineMenuOpen(true);
      }}
    >
      <button
        type="button"
        className="lk-thread-children-toggle"
        aria-label={t('lines.list.toggleTasks', { name: agencyName })}
        aria-expanded={showExpanded}
        aria-controls={`agency-tasks-${agencyId}`}
        onClick={() => setExpanded((value) => !value)}
      >
        <Icon name={showExpanded ? 'Chev' : 'ChevR'} size="sm" />
      </button>

      <button type="button" className={styles.lineButton} title={agencyName} onClick={onOpenLine}>
        <Icon name="Agency" size="sm" className={styles.lineIcon} aria-hidden />
        <Text as="span" className={`lk-conv-item__title ${styles.lineTitle}`} size={12} weight={isLineTabOpen ? 600 : 500}>
          {agencyName}
        </Text>
        {hasRunningTask ? (
          <span className="lk-conversation-status" data-generating="true" title={t('lines.monitor.filterRunning')} aria-hidden="true">
            <span className="lk-conversation-status__dot" aria-hidden />
          </span>
        ) : null}
      </button>

      <div className={`lk-conversation-row__menu-anchor ${styles.lineRowActions}`}>
        <div className="lk-conversation-row__menu">
          <button
            type="button"
            className={styles.lineQuickAddBtn}
            aria-label={`${t('work.newTask')} · ${agencyName}`}
            title={t('work.newTask')}
            onClick={(event) => {
              event.stopPropagation();
              onNewTask();
            }}
          >
            <Icon name="Plus" size="sm" />
          </button>
        </div>
        <ActionMenu
          items={lineRowActionItems()}
          minWidth={200}
          onAction={handleRowAction}
          externalOpen={lineMenuOpen}
          externalAnchorPoint={lineContextMenuPoint}
          onOpenChange={(nextOpen) => {
            setLineMenuOpen(nextOpen);
            if (!nextOpen) setLineContextMenuPoint(null);
          }}
          ariaLabel={t('lines.list.moreActions', { name: agencyName })}
          trigger={(open, toggle) => (
            <div className="lk-conversation-row__menu" data-open={open ? 'true' : undefined}>
              <button
                type="button"
                className="lk-conversation-row__more"
                aria-label={t('lines.list.moreActions', { name: agencyName })}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(event) => {
                  event.stopPropagation();
                  toggle();
                }}
              >
                <Icon name="Dots" size="sm" />
              </button>
            </div>
          )}
        />
      </div>

      {showExpanded ? (
        <div id={`agency-tasks-${agencyId}`} className="lk-thread-children" data-line-tasks={agencyId}>
          <button type="button" className={styles.dropdownActionBtn} aria-label={t('work.newTaskForAgency', { name: agencyName })} onClick={onNewTask}>
            <Icon name="Plus" size="sm" />
            <span>{t('work.newTask')}</span>
          </button>
          {tasksQuery.error ? (
            <p role="alert" className={styles.dropdownNotice}>
              {tasksQuery.error.message}
            </p>
          ) : null}
          {tasksQuery.isLoading && tasks.length === 0 ? (
            <p role="status" className={styles.dropdownNotice}>
              {t('ui.loading.efa64f')}
            </p>
          ) : null}
          {!tasksQuery.isLoading && !tasksQuery.error && visibleTasks.length === 0 ? (
            <p className={styles.dropdownEmpty}>{t('lines.list.noTasksYet')}</p>
          ) : null}
          {visibleTasks.map((task) => (
            <TaskListItemRow
              key={task.id}
              task={task}
              agencyName={agencyName}
              selected={activeTabKey === taskTabKey(agencyId, task.id)}
              onOpenTask={onOpenTask}
              onCopyId={handleCopyTaskId}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}
