import { useBottomPanelTerminal } from '@client/lilka/features/code/hooks/useBottomPanelTerminal';
import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';
import type React from 'react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { type TerminalSession, useTerminalContext } from '@/client/lilka/features/code/contexts/TerminalContext';
import { trpc } from '@/client/lilka/service';

const TERMINAL_MIN_HEIGHT = 120;
const TERMINAL_MAX_HEIGHT_VH = 0.65;

const headerStyle: CSSProperties = {
  height: 24,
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
    const maxH = Math.floor(window.innerHeight * TERMINAL_MAX_HEIGHT_VH);
    const onMove = (e: PointerEvent) => {
      const start = dragStartRef.current;
      if (!start) return;
      const next = Math.min(maxH, Math.max(TERMINAL_MIN_HEIGHT, start.height - (e.clientY - start.y)));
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
  }, [resizing]);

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
        showError(`Falha ao abrir terminal: ${message}`);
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
          showError(`Falha ao encerrar terminal: ${err.message}`);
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
    minHeight: open && dock === 'bottom' ? TERMINAL_MIN_HEIGHT : 0,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    visibility: open ? 'visible' : 'hidden',
    pointerEvents: open ? 'auto' : 'none',
  };

  return (
    <section ref={sectionRef} style={shellStyle} aria-label="Terminal" aria-hidden={!open}>
      {dock === 'bottom' && (
        <div
          onPointerDown={startResize}
          style={{
            height: 4,
            flexShrink: 0,
            cursor: 'row-resize',
            background: resizing ? 'var(--lk-accent)' : 'transparent',
            transition: 'background 0.15s',
          }}
          title="Arraste para redimensionar"
        />
      )}
      <div style={headerStyle}>
        <Icon name="Terminal" size="sm" />
        <div style={{ display: 'flex', minWidth: 0, flex: 1, gap: 4, overflowX: 'auto' }}>
          {sessions.map((session, index) => {
            const active = session.id === activeSession?.id;
            return (
              <button
                key={session.id}
                type="button"
                onClick={() => setActiveSession(session.id)}
                className="lk-btn lk-ghost lk-sm"
                style={{
                  height: 20,
                  padding: '0 7px',
                  maxWidth: 180,
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  background: active ? 'var(--lk-bg-3)' : 'transparent',
                  border: active ? '1px solid var(--lk-border)' : '1px solid transparent',
                }}
                title={session.cwd}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{session.label || `Terminal ${index + 1}`}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="Novo terminal"
          title={`Novo terminal em ${cwd || '.'}`}
          onClick={createTerminal}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ width: 20, height: 20 }}
        >
          <Icon name="Plus" size="sm" />
        </button>
        <button
          type="button"
          aria-label="Encerrar terminal ativo"
          title="Encerrar terminal ativo"
          onClick={killActiveTerminal}
          disabled={!activeSession}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ width: 20, height: 20, color: 'var(--lk-err)' }}
        >
          <Icon name="Trash" size="sm" />
        </button>
        <button
          type="button"
          aria-label="Ocultar terminal"
          title="Ocultar terminal"
          onClick={onClose}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ width: 20, height: 20 }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>
      <div ref={containerRef} style={{ flex: 1, minHeight: 120, padding: 4, overflow: 'hidden' }} />
      {!activeSession && (
        <div
          style={{
            position: 'absolute',
            inset: '28px 0 0',
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            color: 'var(--lk-fg-3)',
            fontSize: 12,
          }}
        >
          Nenhum terminal ativo
        </div>
      )}
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </section>
  );
}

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
