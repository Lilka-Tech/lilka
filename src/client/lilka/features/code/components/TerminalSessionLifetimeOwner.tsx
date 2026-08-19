import { useEffect, useRef } from 'react';
import { trpcClient } from '@/client/lilka/service';
import { type OpenTerminalTab, useEditor } from '../contexts/EditorContext';

export interface TerminalSessionLifetimeOwnerProps {
  openTerminals: OpenTerminalTab[];
  closeAllTerminals: () => unknown;
  destroySession?: (sessionId: string) => Promise<unknown>;
}

/** Owns PTYs for the project lifetime, independently from a visible terminal view. */
export function TerminalSessionLifetimeOwner({ openTerminals, closeAllTerminals, destroySession }: TerminalSessionLifetimeOwnerProps) {
  const openTerminalsRef = useRef(openTerminals);
  openTerminalsRef.current = openTerminals;

  useEffect(() => {
    const destroy = destroySession ?? ((sessionId: string) => trpcClient.terminalRouter.destroySession.mutate({ sessionId }));
    const destroyAllSessions = () => {
      for (const terminal of openTerminalsRef.current) void destroy(terminal.sessionId).catch(() => {});
    };

    window.addEventListener('beforeunload', destroyAllSessions);
    return () => {
      window.removeEventListener('beforeunload', destroyAllSessions);
      destroyAllSessions();
      closeAllTerminals();
    };
  }, [closeAllTerminals, destroySession]);

  return null;
}

/** Production bridge: reads the editor state while keeping the owner independently mountable in tests. */
export function EditorTerminalSessionLifetimeOwner() {
  const { openTerminals, closeAllTerminals } = useEditor();
  return <TerminalSessionLifetimeOwner openTerminals={openTerminals} closeAllTerminals={closeAllTerminals} />;
}
