import { type CSSProperties, type MouseEvent, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EDITOR_TAB_WIDTH } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabMetrics';
import { TerminalView } from '@/client/lilka/features/code/components/organisms/TerminalView/TerminalView';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';

const panelStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 34,
  minWidth: 0,
};

const tabsBarScrollStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignItems: 'stretch',
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

export function ReviewTerminalPanel({
  visible,
  workspaceActive = true,
  onRequestCreateTerminal,
  overlay = false,
}: {
  visible: boolean;
  /** Only the visible review session should auto-create or own live PTYs. */
  workspaceActive?: boolean;
  onRequestCreateTerminal: () => Promise<void>;
  overlay?: boolean;
}) {
  const { projectId } = useProject();
  const { openTerminals, closeTerminal } = useEditor();
  const creatingRef = useRef(false);
  const previousTerminalCountRef = useRef(0);
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(null);

  useEffect(() => {
    const count = openTerminals.length;
    const previousCount = previousTerminalCountRef.current;
    previousTerminalCountRef.current = count;

    if (count === 0) {
      setActiveTerminalId(null);
      return;
    }

    setActiveTerminalId((current) => {
      if (count > previousCount) return openTerminals[count - 1]?.id ?? current;
      if (current && openTerminals.some((terminal) => terminal.id === current)) return current;
      return openTerminals.at(-1)?.id ?? null;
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

  const ensureTerminal = useCallback(async () => {
    if (!visible || !workspaceActive || !projectId || creatingRef.current) return;
    if (openTerminals.length > 0) return;
    await requestTerminal();
  }, [openTerminals.length, projectId, requestTerminal, visible, workspaceActive]);

  useEffect(() => {
    if (!visible) return;
    void ensureTerminal();
  }, [ensureTerminal, visible]);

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

  const handleTabKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, terminalId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setActiveTerminalId(terminalId);
    }
  }, []);

  const rootStyle: CSSProperties = overlay
    ? {
        ...panelStyle,
        position: 'absolute',
        inset: 0,
        zIndex: 2,
        visibility: visible ? 'visible' : 'hidden',
        pointerEvents: visible ? 'auto' : 'none',
      }
    : {
        ...panelStyle,
        display: visible ? 'flex' : 'none',
      };

  return (
    <div style={rootStyle} data-work-surface="terminal" aria-hidden={!visible}>
      <div style={tabsBarStyle} role="tablist" aria-label={uiText('components.open.terminals.74889a')}>
        <div style={tabsBarScrollStyle}>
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
                onClick={() => setActiveTerminalId(terminal.id)}
                onKeyDown={(event) => handleTabKeyDown(event, terminal.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '0 10px',
                  width: EDITOR_TAB_WIDTH,
                  minWidth: EDITOR_TAB_WIDTH,
                  maxWidth: EDITOR_TAB_WIDTH,
                  height: 34,
                  boxSizing: 'border-box',
                  flexShrink: 0,
                  background: selected ? 'var(--lk-bg)' : 'transparent',
                  borderRight: '1px solid var(--lk-border)',
                  borderTop: `2px solid ${selected ? 'var(--lk-accent)' : 'transparent'}`,
                  color: selected ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 11.5,
                  fontFamily: 'var(--lk-ff-mono)',
                  cursor: 'pointer',
                  userSelect: 'none',
                  outline: 'none',
                  overflow: 'hidden',
                }}
              >
                <Icon name="Terminal" size="sm" style={{ width: 12, height: 12, flexShrink: 0, color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{terminal.label}</span>
                <button
                  type="button"
                  aria-label={uiText('projects.close.030ba4', { value0: terminal.label })}
                  onClick={(event) => void handleCloseTerminal(event, terminal.id, terminal.sessionId)}
                  style={{
                    marginLeft: 2,
                    display: 'grid',
                    placeItems: 'center',
                    width: 14,
                    height: 14,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--lk-fg-4)',
                    cursor: 'pointer',
                    borderRadius: 3,
                    flexShrink: 0,
                  }}
                >
                  <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex' }}>
        {openTerminals.map((terminal) => (
          <TerminalView key={terminal.id} sessionId={terminal.sessionId} active={activeTerminalId === terminal.id} />
        ))}
      </div>
    </div>
  );
}
