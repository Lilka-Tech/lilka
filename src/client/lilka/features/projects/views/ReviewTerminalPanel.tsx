import { type CSSProperties, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import {
  editorPinnedTabStyle,
  editorTabAddButtonStyleFor,
  editorTabStyle,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { TerminalView } from '@/client/lilka/features/code/components/organisms/TerminalView/TerminalView';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import styles from './ReviewTerminalPanel.module.css';
import { useWorkPanelTabBarDock, WorkPanelTabBarPortal } from './WorkPanelTabBarPortal';
import { WorkSidePanelFooter } from './WorkSidePanelFooter';

export const TERMINAL_LIST_TAB_KEY = '__terminal_list__';

function TerminalListItem({
  terminal,
  selected,
  visible,
  onSelect,
  onClose,
}: {
  terminal: { id: string; sessionId: string; label: string };
  selected: boolean;
  visible: boolean;
  onSelect: () => void;
  onClose: (event: MouseEvent) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const utils = trpc.useUtils();
  const processesQuery = trpc.terminalRouter.listSessionProcesses.useQuery(
    { sessionId: terminal.sessionId },
    {
      enabled: visible,
      refetchInterval: expanded ? 2_000 : 4_000,
    },
  );
  const stopProcess = trpc.terminalRouter.stopSessionProcess.useMutation({
    onSuccess: () =>
      void utils.terminalRouter.listSessionProcesses.invalidate({
        sessionId: terminal.sessionId,
      }),
  });

  const processes = processesQuery.data ?? [];

  return (
    <div className={styles.terminalGroup} data-terminal-row={terminal.id}>
      <div className={styles.terminalRow} data-active={selected}>
        <button
          type="button"
          className={styles.chevronBtn}
          aria-expanded={expanded}
          aria-controls={`terminal-processes-${terminal.id}`}
          aria-label={uiText('terminal.processes.toggle', {
            name: terminal.label,
          })}
          onClick={() => setExpanded((value) => !value)}
        >
          <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" className={styles.icon12} />
        </button>

        <button type="button" className={styles.selectBtn} onClick={onSelect} title={terminal.label}>
          <Icon name="Terminal" size="sm" className={selected ? `${styles.rowTerminalIcon} ${styles.rowTerminalIconSelected}` : styles.rowTerminalIcon} />
          <span className={styles.terminalLabel}>{terminal.label}</span>
          {processes.length > 0 ? (
            <span
              className={styles.processBadge}
              title={uiText('terminal.processes.runningCount', {
                count: processes.length,
              })}
            >
              <span className={styles.runningDot} aria-hidden="true" />
              {processes.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          className={styles.rowCloseBtn}
          aria-label={uiText('projects.close.030ba4', {
            value0: terminal.label,
          })}
          onClick={onClose}
        >
          <Icon name="X" size="sm" className={styles.icon11} />
        </button>
      </div>

      {expanded ? (
        <div id={`terminal-processes-${terminal.id}`} className={styles.processTree} data-terminal-processes={terminal.id}>
          {processesQuery.isLoading && processes.length === 0 ? (
            <span className={styles.processEmpty} role="status">
              {uiText('ui.loading.efa64f')}
            </span>
          ) : processes.length === 0 ? (
            <span className={styles.processEmpty}>{uiText('terminal.processes.empty')}</span>
          ) : (
            processes.map((proc) => (
              <div
                key={proc.pid}
                className={styles.processItem}
                style={proc.depth > 0 ? { marginLeft: Math.min(proc.depth, 4) * 10 } : undefined}
                title={proc.args}
              >
                <span className={styles.runningDot} aria-hidden="true" />
                <div className={styles.processMain}>
                  <span className={styles.processCommand}>{proc.command}</span>
                  {proc.args && proc.args !== proc.command ? <span className={styles.processArgs}>{proc.args}</span> : null}
                </div>
                <span className={styles.processPid}>#{proc.pid}</span>
                <button
                  type="button"
                  className={styles.rowCloseBtn}
                  disabled={stopProcess.isPending}
                  aria-label={uiText('terminal.processes.stop', {
                    command: proc.command,
                    pid: proc.pid,
                  })}
                  title={uiText('terminal.processes.stop', {
                    command: proc.command,
                    pid: proc.pid,
                  })}
                  onClick={() =>
                    stopProcess.mutate({
                      sessionId: terminal.sessionId,
                      pid: proc.pid,
                    })
                  }
                >
                  <Icon name="X" size="sm" className={styles.icon10} />
                </button>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ReviewTerminalPanel({
  visible,
  workspaceActive = true,
  onRequestCreateTerminal,
  overlay = false,
  listResetKey = 0,
}: {
  visible: boolean;
  /** Only the visible review session should own live PTYs. */
  workspaceActive?: boolean;
  onRequestCreateTerminal: () => Promise<void>;
  overlay?: boolean;
  /** Incrementing this returns the panel to the main terminals list view (mirrors Files explorer reset). */
  listResetKey?: number;
}) {
  const { projectId } = useProject();
  const { openTerminals, closeTerminal } = useEditor();
  const creatingRef = useRef(false);
  const previousTerminalCountRef = useRef(openTerminals.length);
  const [activeTabKey, setActiveTabKey] = useState<string>(TERMINAL_LIST_TAB_KEY);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (listResetKey > 0) setActiveTabKey(TERMINAL_LIST_TAB_KEY);
  }, [listResetKey]);

  useEffect(() => {
    const count = openTerminals.length;
    const previousCount = previousTerminalCountRef.current;
    previousTerminalCountRef.current = count;

    if (count === 0) {
      setActiveTabKey(TERMINAL_LIST_TAB_KEY);
      return;
    }

    setActiveTabKey((current) => {
      // Newly created terminal opens straight into its dedicated tab (like opening a file).
      if (count > previousCount) return openTerminals[count - 1]?.id ?? current;
      if (current === TERMINAL_LIST_TAB_KEY) return TERMINAL_LIST_TAB_KEY;
      if (openTerminals.some((terminal) => terminal.id === current)) return current;
      return openTerminals.at(-1)?.id ?? TERMINAL_LIST_TAB_KEY;
    });
  }, [openTerminals]);

  const requestTerminal = useCallback(async () => {
    if (!projectId || creatingRef.current) return;
    creatingRef.current = true;
    try {
      await onRequestCreateTerminal();
    } finally {
      creatingRef.current = false;
    }
  }, [onRequestCreateTerminal, projectId]);

  const handleCloseTerminal = useCallback(
    async (event: MouseEvent, id: string, sessionId: string) => {
      event.stopPropagation();
      closeTerminal(id);
      try {
        await trpcClient.terminalRouter.destroySession.mutate({ sessionId });
      } catch {
        /* best-effort */
      }
    },
    [closeTerminal],
  );

  const handleTabKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, tabKey: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setActiveTabKey(tabKey);
    }
  }, []);

  const filteredTerminals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return openTerminals;
    return openTerminals.filter((terminal) => terminal.label.toLowerCase().includes(q));
  }, [openTerminals, searchQuery]);

  const showList = activeTabKey === TERMINAL_LIST_TAB_KEY || !openTerminals.some((terminal) => terminal.id === activeTabKey);
  const activeTerminalId = showList ? null : activeTabKey;

  const dockActive = visible && workspaceActive;
  const { docked: tabsDocked } = useWorkPanelTabBarDock('terminal', dockActive);

  const pinnedListTab = (
    <div
      role="tab"
      aria-selected={showList}
      tabIndex={visible ? 0 : -1}
      title={uiText('projects.review.terminal')}
      aria-label={uiText('projects.review.terminal')}
      data-terminal-list-tab="true"
      className="lk-browser-tab lk-browser-tab--pinned"
      onClick={() => setActiveTabKey(TERMINAL_LIST_TAB_KEY)}
      onKeyDown={(event) => handleTabKeyDown(event, TERMINAL_LIST_TAB_KEY)}
      style={editorPinnedTabStyle(showList, tabsDocked)}
    >
      <Icon name="Terminal" size="sm" className={showList ? `${styles.pinnedIcon} ${styles.pinnedIconSelected}` : styles.pinnedIcon} />
    </div>
  );

  const rootStyle: CSSProperties = overlay
    ? {
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        visibility: visible ? 'visible' : 'hidden',
        pointerEvents: visible ? 'auto' : 'none',
      }
    : {
        display: visible ? 'flex' : 'none',
      };

  return (
    <div
      className={`lk-glass-surface ${styles.panel}`}
      style={rootStyle}
      data-work-surface="terminal"
      data-terminal-mode={showList ? 'list' : 'session'}
      aria-hidden={!visible}
    >
      <WorkPanelTabBarPortal dockView="terminal" dockActive={dockActive} pinnedTab={pinnedListTab} ariaLabel={uiText('components.open.terminals.74889a')}>
        {openTerminals.map((terminal) => {
          const key = `__terminal__/${terminal.id}`;
          const selected = activeTerminalId === terminal.id;
          return (
            <div
              key={key}
              role="tab"
              aria-selected={selected}
              tabIndex={visible ? 0 : -1}
              title={terminal.label}
              className="lk-browser-tab"
              onClick={() => setActiveTabKey(terminal.id)}
              onKeyDown={(event) => handleTabKeyDown(event, terminal.id)}
              style={editorTabStyle(selected, true, tabsDocked)}
            >
              <Icon name="Terminal" size="sm" className={selected ? `${styles.tabTerminalIcon} ${styles.tabTerminalIconSelected}` : styles.tabTerminalIcon} />
              <span className={styles.tabLabel}>{terminal.label}</span>
              <button
                type="button"
                className={`lk-browser-tab__close ${styles.tabCloseBtn}`}
                aria-label={uiText('projects.close.030ba4', {
                  value0: terminal.label,
                })}
                onClick={(event) => void handleCloseTerminal(event, terminal.id, terminal.sessionId)}
              >
                <Icon name="X" size="sm" className={styles.icon10} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="lk-browser-tab__add"
          aria-label={uiText('code.new.terminal.ca1e38')}
          title={uiText('code.new.terminal.ca1e38')}
          onClick={() => void requestTerminal()}
          style={editorTabAddButtonStyleFor(tabsDocked)}
        >
          <Icon name="Plus" size="sm" className={styles.icon14} />
        </button>
      </WorkPanelTabBarPortal>

      {showList ? (
        <section aria-label={uiText('components.open.terminals.74889a')} className={styles.listSection} data-terminal-list-view="true">
          <div className={styles.listHeader} data-terminal-list-header="true">
            <span className={styles.listHeaderTitle}>{uiText('terminal.list.heading')}</span>
            {openTerminals.length > 0 ? <span className={styles.listHeaderCount}>{openTerminals.length}</span> : null}
          </div>
          <div className={styles.listScroll}>
            {openTerminals.length === 0 ? (
              <div className={styles.emptyState}>
                <Icon name="Terminal" size="md" className={styles.emptyIcon} aria-hidden="true" />
                <p className={styles.emptyText}>{uiText('terminal.list.empty')}</p>
                <Button variant="default" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => void requestTerminal()}>
                  {uiText('code.new.terminal.ca1e38')}
                </Button>
              </div>
            ) : filteredTerminals.length === 0 ? (
              <div className={styles.emptyList}>{uiText('code.no.results.44deb7')}</div>
            ) : (
              filteredTerminals.map((terminal) => (
                <TerminalListItem
                  key={terminal.id}
                  terminal={terminal}
                  selected={false}
                  visible={visible && showList}
                  onSelect={() => setActiveTabKey(terminal.id)}
                  onClose={(event) => void handleCloseTerminal(event, terminal.id, terminal.sessionId)}
                />
              ))
            )}
          </div>

          <WorkSidePanelFooter data-terminal-list-footer="true">
            <input
              type="search"
              className={styles.searchInput}
              aria-label={uiText('terminal.list.search')}
              placeholder={uiText('terminal.list.search')}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <button
              type="button"
              className={styles.headerIconBtn}
              aria-label={uiText('code.new.terminal.ca1e38')}
              title={uiText('code.new.terminal.ca1e38')}
              onClick={() => void requestTerminal()}
            >
              <Icon name="Plus" size="sm" className={styles.icon13} />
            </button>
          </WorkSidePanelFooter>
        </section>
      ) : null}

      <div className={styles.viewport} style={{ display: showList ? 'none' : 'flex' }} data-terminal-viewport="true">
        {openTerminals.map((terminal) => (
          <TerminalView key={terminal.id} sessionId={terminal.sessionId} label={terminal.label} active={!showList && activeTerminalId === terminal.id} />
        ))}
      </div>
    </div>
  );
}
