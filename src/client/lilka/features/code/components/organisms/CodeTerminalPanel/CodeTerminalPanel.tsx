import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { useBottomPanelTerminal } from '@client/lilka/features/code/hooks/useBottomPanelTerminal';
import { useTerminal } from '@client/lilka/features/code/hooks/useTerminal';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';

const shellStyle: CSSProperties = {
  height: 'clamp(180px, 30vh, 320px)',
  flexShrink: 0,
  background: '#11111b',
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 180,
  maxHeight: '45vh',
  position: 'relative',
  zIndex: 1,
  boxSizing: 'border-box',
};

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
  onClose: () => void;
  dock?: 'bottom' | 'right';
  focusSignal?: number;
}

/**
 * Bottom-dock xterm. Creates a PTY session via `terminalRouter.createSession`
 * on mount, destroys it on unmount. Guards against StrictMode double-mount
 * with a `startedRef`.
 */
export function CodeTerminalPanel({ onClose, dock = 'bottom', focusSignal = 0 }: CodeTerminalPanelProps) {
  const { projectRoot } = useProject();
  const { createSessionMutation, destroySessionMutation } = useBottomPanelTerminal();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const startedRef = useRef(false);
  const sessionIdRef = useRef<string | null>(null);
  const { toast, showError, hideToast } = useToast();
  const { containerRef, fit, focus } = useTerminal({ sessionId, onError: showError });

  useEffect(() => {
    if (!sessionId) return;
    const frame = requestAnimationFrame(() => fit());
    const timeout = window.setTimeout(() => fit(), 80);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [fit, sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    if (focusSignal >= 0) focus();
  }, [focus, focusSignal, sessionId]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const cwd = projectRoot || '.';
    createSessionMutation
      .mutateAsync({ cols: 100, rows: 24, cwd })
      .then((res) => {
        if (res?.id) {
          sessionIdRef.current = res.id;
          setSessionId(res.id);
        } else {
          showError('Terminal não foi iniciado: resposta sem id de sessão.');
          startedRef.current = false;
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        showError(`Falha ao abrir terminal: ${message}`);
        startedRef.current = false;
      });
    return () => {
      const id = sessionIdRef.current;
      if (id) {
        destroySessionMutation.mutate(
          { sessionId: id },
          {
            onError: (err) => {
              console.warn(`[terminal] failed to destroy session ${id}: ${err.message}`);
            },
          },
        );
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSessionMutation.mutateAsync, destroySessionMutation.mutate, projectRoot, showError]);

  return (
    <section
      style={{
        ...shellStyle,
        width: dock === 'right' ? 380 : undefined,
        height: dock === 'right' ? '100%' : shellStyle.height,
        maxHeight: dock === 'right' ? undefined : shellStyle.maxHeight,
        borderTop: dock === 'bottom' ? '1px solid var(--lk-border)' : 0,
        borderLeft: dock === 'right' ? '1px solid var(--lk-border)' : 0,
      }}
      aria-label="Terminal"
    >
      <div style={headerStyle}>
        <Icon name="Terminal" size="sm" />
        <span>TERMINAL</span>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          aria-label="Close terminal"
          title="Close terminal"
          onClick={onClose}
          className="lk-btn lk-ghost lk-sm lk-icon"
          style={{ width: 20, height: 20 }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>
      <div ref={containerRef} style={{ flex: 1, minHeight: 120, padding: 4, overflow: 'hidden' }} />
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </section>
  );
}
