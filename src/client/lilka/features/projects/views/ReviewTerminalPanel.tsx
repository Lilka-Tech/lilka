import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { TerminalView } from '@/client/lilka/features/code/components/organisms/TerminalView/TerminalView';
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
};

const newTabButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 28,
  height: 34,
  padding: 0,
  border: 'none',
  borderRight: '1px solid var(--lk-border)',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  flexShrink: 0,
};

export function ReviewTerminalPanel({
  active,
  onRequestCreateTerminal,
}: {
  active: boolean;
  onRequestCreateTerminal: () => Promise<void>;
}) {
  const { projectId } = useProject();
  const { openTerminals, activeTabKey, setActiveTab, closeTerminal } = useEditor();
  const creatingRef = useRef(false);

  const activeTerminalId = useMemo(() => {
    if (!activeTabKey?.startsWith('__terminal__/')) return openTerminals[0]?.id ?? null;
    return activeTabKey.slice('__terminal__/'.length);
  }, [activeTabKey, openTerminals]);

  const ensureTerminal = useCallback(async () => {
    if (!active || !projectId || creatingRef.current) return;
    if (openTerminals.length > 0) return;
    creatingRef.current = true;
    try {
      await onRequestCreateTerminal();
    } finally {
      creatingRef.current = false;
    }
  }, [active, onRequestCreateTerminal, openTerminals.length, projectId]);

  useEffect(() => {
    if (!active) return;
    void ensureTerminal();
  }, [active, ensureTerminal]);

  const handleCloseTerminal = useCallback(
    async (event: MouseEvent, id: string, sessionId: string) => {
      event.stopPropagation();
      closeTerminal(id);
      try {
        await trpcClient.terminalRouter.destroySession.mutate({ sessionId });
      } catch {
        /* best-effort */
      }
      if (active) void ensureTerminal();
    },
    [active, closeTerminal, ensureTerminal],
  );

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>, key: string) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setActiveTab(key);
      }
    },
    [setActiveTab],
  );

  if (!active) return null;

  return (
    <div style={panelStyle}>
      <div style={{ ...tabsBarStyle, overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none' }} role="tablist" aria-label="Terminais abertos">
        {openTerminals.map((terminal) => {
          const key = `__terminal__/${terminal.id}`;
          const selected = activeTerminalId === terminal.id;
          return (
            <div
              key={key}
              role="tab"
              aria-selected={selected}
              tabIndex={0}
              title={terminal.label}
              onClick={() => setActiveTab(key)}
              onKeyDown={(event) => handleTabKeyDown(event, key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 10px',
                width: 150,
                minWidth: 150,
                maxWidth: 150,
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
                aria-label={`Fechar ${terminal.label}`}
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
        <button type="button" aria-label="Novo terminal" title="Novo terminal" style={newTabButtonStyle} onClick={() => void onRequestCreateTerminal()}>
          <Icon name="Plus" size="sm" />
        </button>
        <div style={{ flex: 1 }} />
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex' }}>
        {openTerminals.map((terminal) => (
          <TerminalView key={terminal.id} sessionId={terminal.sessionId} active={activeTerminalId === terminal.id} />
        ))}
      </div>
    </div>
  );
}
