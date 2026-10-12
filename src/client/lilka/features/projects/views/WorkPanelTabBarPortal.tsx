import { type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  editorTabsBarDockedStyle,
  editorTabsBarStyle,
  editorTabsScrollStyleFor,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { type WorkPanelTabsDockView, useWorkPanelTabsHost, workPanelTabsHostForView } from './workPanelTabsHostContext';

export function useWorkPanelTabBarDock(dockView: WorkPanelTabsDockView, dockActive: boolean) {
  const host = useWorkPanelTabsHost();
  const target = dockActive ? workPanelTabsHostForView(dockView, host) : null;
  return { target, docked: Boolean(target) };
}

/** Renders a tab strip inline or inside the active work aux menu segment in the title band. */
export function WorkPanelTabBarPortal({
  dockView,
  dockActive,
  ariaLabel,
  children,
}: {
  dockView: WorkPanelTabsDockView;
  dockActive: boolean;
  ariaLabel: string;
  children: ReactNode;
}) {
  const { target, docked } = useWorkPanelTabBarDock(dockView, dockActive);

  const bar = (
    <div
      className={`lk-code-editor-tabs${docked ? ' lk-code-editor-tabs--docked' : ''}`}
      style={docked ? editorTabsBarDockedStyle : editorTabsBarStyle}
      role="tablist"
      aria-label={ariaLabel}
    >
      <div className="lk-code-editor-tabs__scroll" style={editorTabsScrollStyleFor(docked)}>
        {children}
      </div>
    </div>
  );

  if (docked && target) return createPortal(bar, target);
  if (!dockActive) return null;
  return bar;
}
