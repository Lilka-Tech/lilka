import { useCallback, useEffect, useRef } from 'react';
import { trpc } from '@/client/lilka/service';
import { cn } from '@/client/lilka/lib/utils';
import { useProject } from '../../../contexts/ProjectContext';
import { useTerminalContext } from '../../../contexts/TerminalContext';
import { TerminalPanel } from './TerminalPanel';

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
    <div className="flex h-full flex-col bg-[color:var(--surface-container-lowest)]">
      <div className="flex border-b border-[color:var(--outline-variant)] bg-[color:var(--surface-container-lowest)]">
        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            className={cn(
              'flex cursor-pointer items-center gap-2 border-none bg-transparent px-4 py-1.5 font-[var(--font-family-base)] text-[11px] text-[color:var(--on-surface-variant)]',
              session.id === activeSessionId &&
                'border-b border-[color:var(--on-surface)] text-[color:var(--on-surface)]',
            )}
            onClick={() => setActiveSession(session.id)}
          >
            {session.label}
            <span
              className="cursor-pointer opacity-50 hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                closeTerminal(session.id);
              }}
            >
              ×
            </span>
          </button>
        ))}
        <button
          type="button"
          className="cursor-pointer border-none bg-transparent px-3 py-1.5 text-sm text-[color:var(--on-surface-variant)]"
          onClick={createTerminal}
        >
          +
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <TerminalPanel sessionId={activeSessionId} />
      </div>
    </div>
  );
}
