import { useCallback, useEffect, useRef } from 'react';
import { trpc } from '@/client/lilka/service';
import { useProject } from '../../../contexts/ProjectContext';
import { useTerminalContext } from '../../../contexts/TerminalContext';
import { TerminalPanel } from './TerminalPanel';
import './BottomPanel.css';

interface BottomPanelProps {
  onAllClosed?: () => void;
}

export function BottomPanel({ onAllClosed }: BottomPanelProps) {
  const { sessions, activeSessionId, addSession, removeSession, setActiveSession } =
    useTerminalContext();
  const { projectRoot } = useProject();
  const createSessionMutation = trpc.terminalRouter.createSession.useMutation();
  const destroySessionMutation = trpc.terminalRouter.destroySession.useMutation();
  const creatingRef = useRef(false);

  const createTerminal = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    try {
      const session = await createSessionMutation.mutateAsync({
        cols: 80,
        rows: 24,
        cwd: projectRoot?.startsWith('/') || projectRoot?.startsWith('~') ? projectRoot : '~',
      });
      addSession({ id: session.id, label: `Terminal ${sessions.length + 1}` });
    } finally {
      creatingRef.current = false;
    }
  }, [projectRoot, sessions.length, createSessionMutation, addSession]);

  const closeTerminal = useCallback(
    async (id: string) => {
      await destroySessionMutation.mutateAsync(id);
      removeSession(id);
      // sessions still has the old value here; check length - 1
      if (sessions.length <= 1) {
        onAllClosed?.();
      }
    },
    [destroySessionMutation, removeSession, sessions.length, onAllClosed],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: intentionally only re-run when projectRoot changes to avoid infinite loops
  useEffect(() => {
    if (sessions.length === 0 && projectRoot) createTerminal();
  }, [projectRoot]);

  return (
    <div className="bottom-panel">
      <div className="bottom-panel__tabs">
        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            className={`bottom-panel__tab ${session.id === activeSessionId ? 'bottom-panel__tab--active' : ''}`}
            onClick={() => setActiveSession(session.id)}
          >
            {session.label}
            <span
              className="bottom-panel__tab-close"
              onClick={(e) => {
                e.stopPropagation();
                closeTerminal(session.id);
              }}
            >
              ×
            </span>
          </button>
        ))}
        <button type="button" className="bottom-panel__tab-add" onClick={createTerminal}>
          +
        </button>
      </div>
      <div className="bottom-panel__content">
        <TerminalPanel sessionId={activeSessionId} />
      </div>
    </div>
  );
}
