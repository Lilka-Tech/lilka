import { createContext, type ReactNode, useContext } from 'react';

const WorkspaceSurfaceActivityContext = createContext(true);

export function WorkspaceSurfaceActivityProvider({ active, children }: { active: boolean; children: ReactNode }) {
  return <WorkspaceSurfaceActivityContext.Provider value={active}>{children}</WorkspaceSurfaceActivityContext.Provider>;
}

export function useWorkspaceSurfaceActive(): boolean {
  return useContext(WorkspaceSurfaceActivityContext);
}
