import { createContext, type ReactNode, useContext } from 'react';
import type { UseAgencyKanbanReturn } from './useAgencyKanban';

const AgencyKanbanContext = createContext<UseAgencyKanbanReturn | null>(null);

export function AgencyKanbanProvider({ value, children }: { value: UseAgencyKanbanReturn; children: ReactNode }) {
  return <AgencyKanbanContext.Provider value={value}>{children}</AgencyKanbanContext.Provider>;
}

export function useOptionalAgencyKanban(): UseAgencyKanbanReturn | null {
  return useContext(AgencyKanbanContext);
}
