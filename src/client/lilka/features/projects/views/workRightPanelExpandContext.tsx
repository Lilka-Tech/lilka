import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

type WorkRightPanelExpandContextValue = {
  expanded: boolean;
  toggleExpanded: () => void;
  setExpanded: (next: boolean) => void;
};

const WorkRightPanelExpandContext = createContext<WorkRightPanelExpandContextValue | null>(null);

export function WorkRightPanelExpandProvider({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const toggleExpanded = useCallback(() => setExpanded((current) => !current), []);

  useEffect(() => {
    if (expanded) document.body.dataset.workRightPanelExpanded = 'true';
    else delete document.body.dataset.workRightPanelExpanded;
    return () => {
      delete document.body.dataset.workRightPanelExpanded;
    };
  }, [expanded]);

  const value = useMemo(() => ({ expanded, toggleExpanded, setExpanded }), [expanded, toggleExpanded]);

  return <WorkRightPanelExpandContext.Provider value={value}>{children}</WorkRightPanelExpandContext.Provider>;
}

export function useWorkRightPanelExpand(): WorkRightPanelExpandContextValue | null {
  return useContext(WorkRightPanelExpandContext);
}
