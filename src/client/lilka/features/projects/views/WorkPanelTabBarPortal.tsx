import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  editorTabsBarDockedStyle,
  editorTabsBarStyle,
  editorTabsScrollStyleFor,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import {
  auxiliaryViewSupportsDockedTabs,
  type ReviewAuxiliaryView,
  useWorkPanelTabsHost,
  type WorkPanelTabsDockView,
  workPanelTabsHostForView,
} from './workPanelTabsHostContext';

export function useWorkPanelTabBarDock(dockView: WorkPanelTabsDockView, dockActive: boolean) {
  const host = useWorkPanelTabsHost();
  const target = dockActive ? workPanelTabsHostForView(dockView, host) : null;
  return { target, docked: Boolean(target) };
}

/**
 * Full-width 40px top band of the work side panel that hosts browser-style tabs
 * for the active view. A `navigation` renderer lets the band interleave the view
 * toggle (active left, others right) around those tabs.
 */
export function WorkPanelTopTabBar({
  view,
  title,
  ariaLabel,
  navigation,
}: {
  view: ReviewAuxiliaryView;
  title?: string;
  ariaLabel: string;
  navigation?: (middle: ReactNode) => ReactNode;
}) {
  const host = useWorkPanelTabsHost();
  const hasTabs = view === 'files' || view === 'terminal' || view === 'browser';
  const slots = (
    <>
      <div className="lk-work-panel-tabstrip__slot" data-active={view === 'files' ? 'true' : 'false'} ref={host?.setFilesHostEl} />
      <div className="lk-work-panel-tabstrip__slot" data-active={view === 'terminal' ? 'true' : 'false'} ref={host?.setTerminalHostEl} />
      <div className="lk-work-panel-tabstrip__slot" data-active={view === 'browser' ? 'true' : 'false'} ref={host?.setBrowserHostEl} />
      <div className="lk-work-panel-tabstrip__slot" data-active={view === 'subagents' ? 'true' : 'false'} ref={host?.setSubagentsHostEl} />
    </>
  );

  return (
    // biome-ignore lint/a11y/useSemanticElements: navigation/tab header container, not a form fieldset.
    <div className="lk-worktree-bar-band" data-has-tabs={hasTabs ? 'true' : 'false'} role="group" aria-label={ariaLabel}>
      {navigation ? (
        navigation(slots)
      ) : (
        <>
          {slots}
          {title && (!hasTabs || !auxiliaryViewSupportsDockedTabs(view)) ? <span className="lk-worktree-bar-band__title">{title}</span> : null}
        </>
      )}
    </div>
  );
}

/** Renders a browser-style tab strip inline or inside the work side-panel top bar. */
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
      onKeyDown={(event) => rovingFocusOnKeyDown(event, { horizontal: true })}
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
