import { useBottomPanelTerminal } from '@client/lilka/features/code/hooks/useBottomPanelTerminal';
import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';
import type React from 'react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { type TerminalSession, useTerminalContext } from '@/client/lilka/features/code/contexts/TerminalContext';
import { trpc } from '@/client/lilka/service';

const TERMINAL_MIN_HEIGHT = 120;
const TERMINAL_MAX_HEIGHT_VH = 0.65;

const headerStyle: CSSProperties = {
  minHeight: 28,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  padding: '0 8px',
  gap: 6,
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  fontFamily: 'var(--lk-ff-mono)',
  minWidth: 0,
};

const sessionTabsStyle: CSSProperties = {
  display: 'flex',
  minWidth: 0,
  flex: 1,
  gap: 4,
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
};

const terminalButtonStyle: CSSProperties = {
  width: 44,
  height: 44,
  margin: '-10px',
  flexShrink: 0,
};

const terminalButtonVisualStyle: CSSProperties = {
  width: 24,
  height: 24,
};

const terminalTabHitTargetStyle: CSSProperties = {
  height: 44,
  margin: '-11px 0',
};

const terminalTabVisualStyle: CSSProperties = {
  height: 22,
  padding: '0 7px',
};

const terminalContainerStyle: CSSProperties = {
  flex: 1,
  minHeight: 120,
  padding: 4,
  overflow: 'hidden',
};

const terminalStateOverlayStyle: CSSProperties = {
  position: 'absolute',
  inset: '32px 0 0',
  display: 'grid',
  placeItems: 'center',
  padding: 12,
  minWidth: 0,
};

export interface CodeTerminalPanelProps {
  open: boolean;
  onClose: () => void;
  dock?: 'bottom' | 'right';
  focusSignal?: number;
  cwd: string;
}

/**
 * Bottom-dock xterm. The panel owns only the visual xterm subscription.
 * PTY sessions stay alive in the backend until the user explicitly kills them.
 */
export function CodeTerminalPanel({ open, onClose, dock = 'bottom', focusSignal = 0, cwd }: CodeTerminalPanelProps) {
  const { createSessionMutation, destroySessionMutation } = useBottomPanelTerminal();
  const { sessions, activeSessionId, addSession, removeSession, syncSessions, setActiveSession } = useTerminalContext();
  const [panelHeight, setPanelHeight] = useState(280);
  const [maxPanelHeight, setMaxPanelHeight] = useState(() => getTerminalMaxHeight());
  const sectionRef = useRef<HTMLElement | null>(null);
  const dragStartRef = useRef<{ y: number; height: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const creatingSessionRef = useRef(false);
  const didEnsureInitialSessionRef = useRef(false);
  const serverSessionsRef = useRef<TerminalSession[]>([]);
  const [hasSessionSnapshot, setHasSessionSnapshot] = useState(false);
  const { toast, showError, hideToast } = useToast();
  const activeSession = useMemo(() => sessions.find((session) => session.id === activeSessionId) ?? sessions[0] ?? null, [activeSessionId, sessions]);
  const { containerRef, fit, focus } = useTerminal({ sessionId: open ? (activeSession?.id ?? null) : null, onError: showError });

  useEffect(() => {
    if (!open) return;
    const updateMaxHeight = () => {
      const nextMaxHeight = getTerminalMaxHeight();
      setMaxPanelHeight(nextMaxHeight);
      setPanelHeight((height) => Math.min(nextMaxHeight, Math.max(TERMINAL_MIN_HEIGHT, height)));
    };
    updateMaxHeight();
    window.addEventListener('resize', updateMaxHeight);
    return () => window.removeEventListener('resize', updateMaxHeight);
  }, [open]);

  trpc.terminalRouter.subscribeSessions.useSubscription(undefined, {
    enabled: open,
    onData: (data) => {
      const rawSessions = data as unknown as Array<{ id: string; pid: number; cwd: string; createdAt?: Date | string }>;
      const nextSessions = rawSessions.map((session, index) => toClientTerminalSession(session, index));
      serverSessionsRef.current = nextSessions;
      syncSessions(nextSessions);
      setHasSessionSnapshot(true);
    },
    onError: (err) => {
      showError(`Falha ao sincronizar terminais: ${err.message}`);
    },
  });

  useEffect(() => {
    if (open) return;
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement && sectionRef.current?.contains(activeElement)) {
      activeElement.blur();
    }
  }, [open]);

  useEffect(() => {
    if (!open || !activeSession) return;
    const frame = requestAnimationFrame(() => fit());
    const timeout = window.setTimeout(() => fit(), 80);
    const slowTimeout = window.setTimeout(() => fit(), 220);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      window.clearTimeout(slowTimeout);
    };
  }, [activeSession, fit, open]);

  useEffect(() => {
    if (!open || !activeSession) return;
    if (focusSignal >= 0) focus();
  }, [activeSession, focus, focusSignal, open]);

  useEffect(() => {
    if (open) return;
    didEnsureInitialSessionRef.current = false;
    serverSessionsRef.current = [];
    setHasSessionSnapshot(false);
  }, [open]);

  useEffect(() => {
    if (!activeSession) return;
    if (activeSession.id !== activeSessionId) setActiveSession(activeSession.id);
  }, [activeSession, activeSessionId, setActiveSession]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const next = Math.min(maxPanelHeight, Math.max(TERMINAL_MIN_HEIGHT, start.height - (e.clientY - start.y)));
      setPanelHeight(next);
    };
    const onUp = () => {
      dragStartRef.current = null;
      setResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [maxPanelHeight, resizing]);

  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragStartRef.current = { y: e.clientY, height: panelHeight };
      setResizing(true);
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
    },
    [panelHeight],
  );

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      setPanelHeight((height) => {
        return Math.min(maxPanelHeight, Math.max(TERMINAL_MIN_HEIGHT, height + (event.key === 'ArrowUp' ? 16 : -16)));
      });
    },
    [maxPanelHeight],
  );

  const createTerminal = useCallback(() => {
    if (creatingSessionRef.current) return;
    creatingSessionRef.current = true;
    createSessionMutation
      .mutateAsync({ cols: 100, rows: 24, cwd: cwd || '.' })
      .then((res) => {
        if (res?.id) {
          addSession(toClientTerminalSession(res, sessions.length));
        } else {
          showError('Terminal não foi iniciado: resposta sem id de sessão.');
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        showError(`Não foi possível abrir terminal: ${message}`);
      })
      .finally(() => {
        creatingSessionRef.current = false;
      });
  }, [addSession, createSessionMutation, cwd, sessions.length, showError]);

  useEffect(() => {
    if (!open || !hasSessionSnapshot || creatingSessionRef.current || didEnsureInitialSessionRef.current) {
      return;
    }
    if (sessions.length > 0 || serverSessionsRef.current.length > 0) {
      didEnsureInitialSessionRef.current = true;
      return;
    }
    didEnsureInitialSessionRef.current = true;
    createTerminal();
  }, [createTerminal, hasSessionSnapshot, open, sessions.length]);

  const killActiveTerminal = useCallback(() => {
    if (!activeSession) return;
    destroySessionMutation.mutate(
      { sessionId: activeSession.id },
      {
        onError: (err) => {
          showError(`Não foi possível encerrar terminal: ${err.message}`);
        },
        onSuccess: () => {
          removeSession(activeSession.id);
        },
      },
    );
  }, [activeSession, destroySessionMutation, removeSession, showError]);

  const shellStyle: CSSProperties = {
    height: open ? (dock === 'right' ? '100%' : panelHeight) : 0,
    width: dock === 'right' ? (open ? 380 : 0) : undefined,
    flexShrink: 0,
    background: 'var(--lk-panel)',
    borderTop: open && dock === 'bottom' ? '1px solid var(--lk-border)' : 0,
    borderLeft: open && dock === 'right' ? '1px solid var(--lk-border)' : 0,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    minHeight: open && dock === 'bottom' ? TERMINAL_MIN_HEIGHT : 0,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    visibility: open ? 'visible' : 'hidden',
    pointerEvents: open ? 'auto' : 'none',
  };

  const isWaitingForSessions = open && !hasSessionSnapshot;
  const isCreatingInitialSession = open && hasSessionSnapshot && sessions.length === 0 && (creatingSessionRef.current || createSessionMutation.isPending);

  return (
    <section ref={sectionRef} style={shellStyle} aria-label="Terminal integrado" aria-hidden={!open}>
      <style>{terminalInteractionStyles}</style>
      {dock === 'bottom' && (
        // biome-ignore lint/a11y/useSemanticElements: Adjustable resize separators need an explicit ARIA role.
        <div
          role="separator"
          tabIndex={0}
          aria-label="Redimensionar altura do terminal"
          aria-orientation="horizontal"
          aria-valuemin={TERMINAL_MIN_HEIGHT}
          aria-valuemax={maxPanelHeight}
          aria-valuenow={panelHeight}
          aria-valuetext={`${panelHeight} pixels de altura`}
          onPointerDown={startResize}
          onKeyDown={handleResizeKeyDown}
          style={{
            height: 8,
            margin: '-2px 0',
            border: 0,
            flexShrink: 0,
            cursor: 'row-resize',
            background: resizing
              ? 'linear-gradient(to bottom, transparent 3px, var(--lk-accent) 3px, var(--lk-accent) 5px, transparent 5px)'
              : 'linear-gradient(to bottom, transparent 3px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 3px, color-mix(in srgb, var(--lk-border-strong) 55%, transparent) 4px, transparent 4px)',
            transition: 'background 0.15s',
          }}
          title="Arraste ou use setas para redimensionar o terminal"
        />
      )}
      <div style={headerStyle}>
        <Icon name="Terminal" size="sm" />
        <div style={sessionTabsStyle} role="tablist" aria-label="Sessões de terminal">
          {sessions.map((session, index) => {
            const active = session.id === activeSession?.id;
            return (
              <button
                key={session.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Selecionar ${session.label || `Terminal ${index + 1}`} em ${session.cwd}`}
                onClick={() => setActiveSession(session.id)}
                className="lk-terminal-tab"
                style={{
                  ...terminalTabHitTargetStyle,
                  maxWidth: 180,
                  minWidth: 0,
                }}
                title={session.cwd}
              >
                <span
                  className="lk-terminal-tab-visual"
                  data-active={active ? 'true' : undefined}
                  style={{
                    ...terminalTabVisualStyle,
                    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                    background: active ? 'var(--lk-bg-3)' : 'transparent',
                    borderColor: active ? 'var(--lk-border)' : 'transparent',
                  }}
                >
                  {session.label || `Terminal ${index + 1}`}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label={`Abrir novo terminal em ${cwd || '.'}`}
          title={`Abrir novo terminal em ${cwd || '.'}`}
          onClick={createTerminal}
          disabled={createSessionMutation.isPending || creatingSessionRef.current}
          className="lk-terminal-action"
          style={terminalButtonStyle}
        >
          <span className="lk-terminal-action-visual" style={terminalButtonVisualStyle} aria-hidden="true">
            <Icon name="Plus" size="sm" />
          </span>
          <span className="lk-sr-only">Abrir novo terminal</span>
        </button>
        <button
          type="button"
          aria-label="Encerrar terminal ativo"
          title="Encerrar terminal ativo"
          onClick={killActiveTerminal}
          disabled={!activeSession || destroySessionMutation.isPending}
          className="lk-terminal-action"
          data-tone="danger"
          style={terminalButtonStyle}
        >
          <span className="lk-terminal-action-visual" style={terminalButtonVisualStyle} aria-hidden="true">
            <Icon name="Trash" size="sm" />
          </span>
          <span className="lk-sr-only">Encerrar terminal ativo</span>
        </button>
        <button
          type="button"
          aria-label="Ocultar terminal"
          title="Ocultar terminal"
          onClick={onClose}
          className="lk-terminal-action"
          style={terminalButtonStyle}
        >
          <span className="lk-terminal-action-visual" style={terminalButtonVisualStyle} aria-hidden="true">
            <Icon name="X" size="sm" />
          </span>
          <span className="lk-sr-only">Ocultar terminal</span>
        </button>
      </div>
      <div ref={containerRef} style={terminalContainerStyle} />
      {(isWaitingForSessions || isCreatingInitialSession || !activeSession) && (
        <div style={terminalStateOverlayStyle}>
          {isWaitingForSessions || isCreatingInitialSession ? (
            <InlineStatus compact icon="Terminal">
              Sincronizando sessões de terminal.
            </InlineStatus>
          ) : (
            <EmptyState
              icon="Terminal"
              title="Nenhum terminal ativo"
              description="Abra uma sessão para executar comandos na pasta atual do projeto."
              density="inline"
              role="note"
              actions={[{ label: 'Abrir terminal', onClick: createTerminal }]}
            />
          )}
        </div>
      )}
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </section>
  );
}

function getTerminalMaxHeight(): number {
  if (typeof window === 'undefined') return 520;
  return Math.max(TERMINAL_MIN_HEIGHT, Math.floor(window.innerHeight * TERMINAL_MAX_HEIGHT_VH));
}

const terminalInteractionStyles = `
.lk-terminal-tab,
.lk-terminal-action {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--lk-fg-3);
  font: inherit;
  cursor: pointer;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}

.lk-terminal-tab {
  flex: 0 1 auto;
  overflow: hidden;
}

.lk-terminal-tab-visual,
.lk-terminal-action-visual {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: var(--lk-r-sm);
  box-sizing: border-box;
  transition:
    background 120ms ease,
    border-color 120ms ease,
    color 120ms ease,
    box-shadow 120ms ease;
}

.lk-terminal-tab-visual {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  line-height: 20px;
}

.lk-terminal-action:hover:not(:disabled) .lk-terminal-action-visual,
.lk-terminal-tab:hover .lk-terminal-tab-visual {
  background: var(--lk-bg-3);
  color: var(--lk-fg);
}

.lk-terminal-action[data-tone='danger'] .lk-terminal-action-visual {
  color: var(--lk-err);
}

.lk-terminal-action[data-tone='danger']:hover:not(:disabled) .lk-terminal-action-visual {
  background: var(--lk-err-soft);
  border-color: color-mix(in srgb, var(--lk-err) 26%, transparent);
}

.lk-terminal-action:focus-visible .lk-terminal-action-visual,
.lk-terminal-tab:focus-visible .lk-terminal-tab-visual {
  box-shadow: 0 0 0 2px var(--lk-accent-ring);
}

.lk-terminal-action:active:not(:disabled) .lk-terminal-action-visual,
.lk-terminal-tab:active .lk-terminal-tab-visual {
  transform: translateY(0.5px);
}

.lk-terminal-action:disabled {
  cursor: not-allowed;
}

.lk-terminal-action:disabled .lk-terminal-action-visual {
  color: var(--lk-fg-4);
  opacity: 0.72;
}
`;

function basename(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}

function toClientTerminalSession(session: { id: string; pid: number; cwd: string; createdAt?: Date | string }, index: number): TerminalSession {
  const cwdLabel = basename(session.cwd) || 'terminal';
  return {
    id: session.id,
    pid: session.pid,
    cwd: session.cwd,
    createdAt: session.createdAt instanceof Date ? session.createdAt.toISOString() : session.createdAt,
    label: `${cwdLabel} ${index + 1}`,
  };
}
