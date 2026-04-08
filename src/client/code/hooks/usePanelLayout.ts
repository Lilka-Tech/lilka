import { useCallback, useState } from 'react';
import { PANEL_DEFAULTS } from '../constants/panel-defaults';

export interface PanelVisibility {
  leftSidebar: boolean;
  rightSidebar: boolean;
  bottomPanel: boolean;
}

export function usePanelLayout() {
  const [visibility, setVisibility] = useState<PanelVisibility>({
    leftSidebar: PANEL_DEFAULTS.leftSidebar.visible,
    rightSidebar: PANEL_DEFAULTS.rightSidebar.visible,
    bottomPanel: PANEL_DEFAULTS.bottomPanel.visible,
  });

  const toggleLeftSidebar = useCallback(() => {
    setVisibility((prev) => ({ ...prev, leftSidebar: !prev.leftSidebar }));
  }, []);

  const toggleRightSidebar = useCallback(() => {
    setVisibility((prev) => ({ ...prev, rightSidebar: !prev.rightSidebar }));
  }, []);

  const toggleBottomPanel = useCallback(() => {
    setVisibility((prev) => ({ ...prev, bottomPanel: !prev.bottomPanel }));
  }, []);

  return { visibility, toggleLeftSidebar, toggleRightSidebar, toggleBottomPanel };
}
