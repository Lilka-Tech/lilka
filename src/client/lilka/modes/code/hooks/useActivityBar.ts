import { useCallback, useState } from 'react';

export type ActivityPanel = 'files' | 'search' | 'agents' | 'agencies' | 'skills';

export function useActivityBar() {
  const [activePanel, setActivePanel] = useState<ActivityPanel>('files');
  const switchPanel = useCallback((panel: ActivityPanel) => setActivePanel(panel), []);
  return { activePanel, switchPanel };
}
