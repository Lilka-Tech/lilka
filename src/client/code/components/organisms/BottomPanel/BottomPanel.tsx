import { useCallback, useEffect } from 'react';
import { trpc } from '@/client/shared/service';
import { useProject } from '../../../contexts/ProjectContext';
import { useTerminalContext } from '../../../contexts/TerminalContext';
import { TerminalPanel } from './TerminalPanel';
import './BottomPanel.css';

export function BottomPanel() {
  const { sessions, activeSessionId, addSession, removeSession, setActiveSession } = useTerminalContext();
  const { projectRoot } = useProject();
  const createSessionMutation = trpc.terminalRouter.createSession.useMutation();
  const destroySessionMutation = trpc.terminalRouter.destroySession.useMutation();

  const createTerminal = useCallback(async () => {
    const session = await createSessionMutation.mutateAsync({
      cols: 80, rows: 24, cwd: projectRoot || '/tmp',
    });
    addSession({ id: session.id, label: `Terminal ${sessions.length + 1}` });
  }, [projectRoot, sessions.length, createSessionMutation, addSession]);

  const closeTerminal = useCallback(async (id: string) => {
    await destroySessionMutation.mutateAsync(id);
    removeSession(id);
  }, [destroySessionMutation, removeSession]);

  useEffect(() => {
    if (sessions.length === 0 && projectRoot) createTerminal();
  }, [projectRoot]);

  return (
    <div className="bottom-panel">
      <div className="bottom-panel__tabs">
        {sessions.map((session) => (
          <button key={session.id} type="button"
            className={`bottom-panel__tab ${session.id === activeSessionId ? 'bottom-panel__tab--active' : ''}`}
            onClick={() => setActiveSession(session.id)}>
            {session.label}
            <span className="bottom-panel__tab-close" onClick={(e) => { e.stopPropagation(); closeTerminal(session.id); }}>×</span>
          </button>
        ))}
        <button type="button" className="bottom-panel__tab-add" onClick={createTerminal}>+</button>
      </div>
      <div className="bottom-panel__content">
        <TerminalPanel sessionId={activeSessionId} />
      </div>
    </div>
  );
}
