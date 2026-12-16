import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import {
  editorTabStyle,
  editorTabsBarDockedStyle,
  editorTabsBarStyle,
  editorTabsScrollStyleFor,
} from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editorTabStyles';
import { rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import {
  auxiliaryViewSupportsDockedTabs,
  type ReviewAuxiliaryView,
  useWorkPanelTabsHost,
  type WorkPanelTabsDockView,
  workPanelTabsHostForView,
} from './workPanelTabsHostContext';

/** Pinned identity tab of each panel view; Files and Terminal own their own clickable pinned root tabs. */
const VIEW_TABS: Partial<Record<ReviewAuxiliaryView, { icon: IconName; label: string }>> = {
  conversations: { icon: 'Chat', label: uiText('work.threads') },
  changes: { icon: 'Git', label: uiText('chat.changes.bf529a') },
  terminal: { icon: 'Terminal', label: uiText('projects.review.terminal') },
  subagents: { icon: 'Agents', label: uiText('work.agencySubagents') },
  browser: { icon: 'Web', label: uiText('components.browser.d4fd11') },
  tasks: { icon: 'Agency', label: uiText('work.agencyTasks') },
};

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
  const pinned =
    view === 'files' || view === 'terminal'
      ? null
      : (() => {
          const meta = VIEW_TABS[view];
          if (!meta) return null;
          return (
            <div
              role="tab"
              aria-selected
              tabIndex={-1}
              title={meta.label}
              aria-label={meta.label}
              className="lk-browser-tab lk-browser-tab--pinned"
              style={{
                ...editorTabStyle(true, false, true),
                justifyContent: 'center',
                flex: '0 0 38px',
                width: 38,
                minWidth: 38,
                maxWidth: 38,
                padding: 0,
                marginRight: 2,
                marginBottom: -1,
              }}
            >
              <Icon name={meta.icon} size="sm" style={{ color: 'var(--lk-accent)' }} />
            </div>
          );
        })();
  const slots = (
    <>
      {pinned}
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
  pinnedTab,
  children,
}: {
  dockView: WorkPanelTabsDockView;
  dockActive: boolean;
  ariaLabel: string;
  pinnedTab?: ReactNode;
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
      {pinnedTab}
      <div className="lk-code-editor-tabs__scroll" style={editorTabsScrollStyleFor(docked)}>
        {children}
      </div>
    </div>
  );

  if (docked && target) return createPortal(bar, target);
  if (!dockActive) return null;
  return bar;
}
