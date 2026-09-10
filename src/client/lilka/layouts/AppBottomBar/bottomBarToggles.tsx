import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import { t as uiText } from '@/client/lilka/i18n';
import { normalizeProjectWorkspaceTab } from '@/client/lilka/lib/routes';

function BottomBarToggle({ label, pressed, icon, onToggle }: { label: string; pressed: boolean; icon: IconName; onToggle: () => void }) {
  return (
    <Tooltip label={label}>
      <button
        className="lk-electron-bottombar__item"
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onToggle}
      >
        <span className="lk-electron-bottombar__icon-wrap">
          <Icon name={icon} size="sm" style={{ width: 15, height: 15 }} />
        </span>
      </button>
    </Tooltip>
  );
}

const sideGroupStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  flexShrink: 0,
};

function BottomBarSideGroup({ side, children }: { side: 'left' | 'right'; children: ReactNode }) {
  return (
    <>
      {side === 'right' ? <span className="lk-electron-bottombar__divider" aria-hidden="true" /> : null}
      <div className={`lk-electron-bottombar__side lk-electron-bottombar__side--${side}`} style={sideGroupStyle}>
        {children}
      </div>
    </>
  );
}

export function harnessHasLeftSidebar(harnessSubview: string | null | undefined): boolean {
  return harnessSubview === 'workshop' || harnessSubview === 'resources' || harnessSubview === 'settings';
}

export function BottomBarLeftToggles({
  activeTab,
  workView,
  harnessSubview,
}: {
  activeTab: ProjectWorkspaceTab;
  workView?: string | null;
  harnessSubview?: string | null;
}) {
  const {
    workConversationFocus,
    setWorkConversationFocus,
    setChatSidebarHidden,
    chatSidebarHidden,
    toggleChatSidebarHidden,
    agenciesSidebarHidden,
    toggleAgenciesSidebarHidden,
    harnessNavigationHidden,
    toggleHarnessNavigationHidden,
    workshopExplorerHidden,
    toggleWorkshopExplorerHidden,
  } = useWorkspaceChrome();

  if (activeTab === 'work') {
    if (workView === 'agencies') {
      return (
        <BottomBarSideGroup side="left">
          <BottomBarToggle
            label={agenciesSidebarHidden ? uiText('layouts.show.agency.list.26cf80') : uiText('layouts.hide.agency.list.63c60c')}
            pressed={!agenciesSidebarHidden}
            icon={agenciesSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
            onToggle={toggleAgenciesSidebarHidden}
          />
        </BottomBarSideGroup>
      );
    }
    return (
      <BottomBarSideGroup side="left">
        <BottomBarToggle
          label={
            chatSidebarHidden || workConversationFocus ? uiText('components.show.conversation.list.ef815c') : uiText('layouts.hide.conversation.list.a8ffe4')
          }
          pressed={!chatSidebarHidden && !workConversationFocus}
          icon={chatSidebarHidden || workConversationFocus ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={() => {
            if (workConversationFocus) {
              setWorkConversationFocus(false);
              setChatSidebarHidden(false);
            } else toggleChatSidebarHidden();
          }}
        />
      </BottomBarSideGroup>
    );
  }

  if (activeTab === 'harness' && harnessHasLeftSidebar(harnessSubview)) {
    if (harnessSubview === 'workshop') {
      return (
        <BottomBarSideGroup side="left">
          <BottomBarToggle
            label={workshopExplorerHidden ? uiText('components.show.workshop.list.74b2cd') : uiText('layouts.hide.workshop.list.f35e89')}
            pressed={!workshopExplorerHidden}
            icon={workshopExplorerHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
            onToggle={toggleWorkshopExplorerHidden}
          />
        </BottomBarSideGroup>
      );
    }

    return (
      <BottomBarSideGroup side="left">
        <BottomBarToggle
          label={harnessNavigationHidden ? uiText('layouts.show.harness.sections.f8fec1') : uiText('layouts.hide.harness.sections.9a7c7e')}
          pressed={!harnessNavigationHidden}
          icon={harnessNavigationHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={toggleHarnessNavigationHidden}
        />
      </BottomBarSideGroup>
    );
  }

  return <div className="lk-electron-bottombar__side lk-electron-bottombar__side--left" style={sideGroupStyle} />;
}

export function BottomBarRightToggles({
  activeTab,
  workView,
}: {
  activeTab: ProjectWorkspaceTab;
  workView?: string | null;
  hasGitRepositories?: boolean;
  isHomeProject?: boolean;
}) {
  const { codeSidebarHidden, setCodeSidebarHidden } = useWorkspaceChrome();
  if (activeTab !== 'work' || workView === 'agencies') return null;
  return (
    <BottomBarSideGroup side="right">
      <BottomBarToggle
        label={codeSidebarHidden ? uiText('layouts.show.files.and.terminals.d6c239') : uiText('layouts.hide.side.panel.3eb496')}
        pressed={!codeSidebarHidden}
        icon={codeSidebarHidden ? 'PanelRightOpen' : 'PanelRightClose'}
        onToggle={() => setCodeSidebarHidden(!codeSidebarHidden)}
      />
    </BottomBarSideGroup>
  );
}

export function projectWorkspaceContextFromPath(pathname: string, search: string) {
  const parts = pathname.split('/').filter(Boolean);
  const segment = parts[2];
  const activeTab = normalizeProjectWorkspaceTab(segment);
  const workView = segment === 'agencies' ? 'agencies' : new URLSearchParams(search).get('view');
  const harnessSubview = segment === 'harness' ? (parts[3] ?? null) : null;
  return { activeTab, workView, harnessSubview };
}
