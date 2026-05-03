import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';

export interface TerminalSession {
  id: string;
  label: string;
  cwd: string;
  pid?: number;
  createdAt?: string;
}

interface TerminalContextValue {
  sessions: TerminalSession[];
  activeSessionId: string | null;
  addSession: (session: TerminalSession) => void;
  removeSession: (id: string) => void;
  syncSessions: (sessions: TerminalSession[]) => void;
  setActiveSession: (id: string) => void;
}

const TerminalContext = createContext<TerminalContextValue | null>(null);
const CODE_ACTIVE_TERMINAL_KEY = 'lilka:code:activeTerminal';

function readStoredActiveTerminal(): string | null {
  try {
    return localStorage.getItem(CODE_ACTIVE_TERMINAL_KEY);
  } catch {
    return null;
  }
}

function writeStoredActiveTerminal(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(CODE_ACTIVE_TERMINAL_KEY, id);
    } else {
      localStorage.removeItem(CODE_ACTIVE_TERMINAL_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function TerminalProvider({ children }: { children: ReactNode }) {
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(readStoredActiveTerminal);

  const addSession = useCallback((session: TerminalSession) => {
    setSessions((prev) => (prev.some((item) => item.id === session.id) ? prev.map((item) => (item.id === session.id ? session : item)) : [...prev, session]));
    setActiveSessionId(session.id);
    writeStoredActiveTerminal(session.id);
  }, []);

  const removeSession = useCallback((id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      setActiveSessionId((current) => {
        const nextActive = current === id ? (next.at(-1)?.id ?? null) : current;
        writeStoredActiveTerminal(nextActive);
        return nextActive;
      });
      return next;
    });
  }, []);

  const syncSessions = useCallback((nextSessions: TerminalSession[]) => {
    setSessions(nextSessions);
    setActiveSessionId((current) => {
      const stored = readStoredActiveTerminal();
      const nextActive =
        current && nextSessions.some((session) => session.id === current)
          ? current
          : stored && nextSessions.some((session) => session.id === stored)
            ? stored
            : (nextSessions.at(-1)?.id ?? null);
      writeStoredActiveTerminal(nextActive);
      return nextActive;
    });
  }, []);

  const setActiveSession = useCallback((id: string) => {
    setActiveSessionId(id);
    writeStoredActiveTerminal(id);
  }, []);

  return (
    <TerminalContext.Provider value={{ sessions, activeSessionId, addSession, removeSession, syncSessions, setActiveSession }}>
      {children}
    </TerminalContext.Provider>
  );
}

export function useTerminalContext() {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error('useTerminalContext must be used within TerminalProvider');
  return ctx;
}
