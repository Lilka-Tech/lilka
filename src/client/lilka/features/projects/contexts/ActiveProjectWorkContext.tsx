import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

export type ActiveProjectWork = { conversationId?: string | null; taskId?: string | null };
type ProjectWorkSurface = 'broker' | 'code';

interface ActiveProjectWorkContextValue {
  activeWork: ActiveProjectWork | null;
  publish: (surface: ProjectWorkSurface, work: ActiveProjectWork | null) => void;
}

const ActiveProjectWorkContext = createContext<ActiveProjectWorkContextValue>({ activeWork: null, publish: () => undefined });

export function ActiveProjectWorkProvider({ activeSurface, children }: { activeSurface: ProjectWorkSurface | null; children: ReactNode }) {
  const [workBySurface, setWorkBySurface] = useState<Record<ProjectWorkSurface, ActiveProjectWork | null>>({ broker: null, code: null });
  const publish = useCallback((surface: ProjectWorkSurface, work: ActiveProjectWork | null) => {
    setWorkBySurface((current) => {
      const previous = current[surface];
      if (previous?.conversationId === work?.conversationId && previous?.taskId === work?.taskId) return current;
      return { ...current, [surface]: work };
    });
  }, []);
  const value = useMemo(() => ({ activeWork: activeSurface ? workBySurface[activeSurface] : null, publish }), [activeSurface, publish, workBySurface]);
  return <ActiveProjectWorkContext.Provider value={value}>{children}</ActiveProjectWorkContext.Provider>;
}

export function useActiveProjectWork() {
  return useContext(ActiveProjectWorkContext);
}
