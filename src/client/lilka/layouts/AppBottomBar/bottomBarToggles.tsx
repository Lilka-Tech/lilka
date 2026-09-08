import type { CSSProperties, ReactNode } from 'react';
import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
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
            label={agenciesSidebarHidden ? 'Mostrar lista de agências' : 'Ocultar lista de agências'}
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
          label={chatSidebarHidden || workConversationFocus ? 'Mostrar lista de conversas' : 'Ocultar lista de conversas'}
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
            label={workshopExplorerHidden ? 'Mostrar lista do Workshop' : 'Ocultar lista do Workshop'}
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
          label={harnessNavigationHidden ? 'Mostrar seções do Harness' : 'Ocultar seções do Harness'}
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
  hasGitRepositories = false,
  isHomeProject = false,
}: {
  activeTab: ProjectWorkspaceTab;
  workView?: string | null;
  hasGitRepositories?: boolean;
  isHomeProject?: boolean;
}) {
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarHidden, setCodeSidebarTab, workConversationFocus, setWorkConversationFocus } = useWorkspaceChrome();

  if (activeTab === 'work') {
    if (workView === 'agencies') {
      return null;
    }
    if (isHomeProject) {
      const filesOpen = !workConversationFocus && !codeSidebarHidden && codeSidebarTab === 'files';
      const changesOpen = hasGitRepositories && !workConversationFocus && !codeSidebarHidden && codeSidebarTab === 'changes';
      return (
        <BottomBarSideGroup side="right">
          <BottomBarToggle
            label={filesOpen ? 'Ocultar arquivos' : 'Mostrar arquivos'}
            pressed={filesOpen}
            icon={filesOpen ? 'PanelRightClose' : 'PanelRightOpen'}
            onToggle={() => {
              if (filesOpen) {
                setCodeSidebarHidden(true);
                return;
              }
              setWorkConversationFocus(false);
              setCodeSidebarTab('files');
              setCodeSidebarHidden(false);
            }}
          />
          {hasGitRepositories ? (
            <BottomBarToggle
              label={changesOpen ? 'Ocultar alterações' : 'Mostrar alterações'}
              pressed={changesOpen}
              icon={changesOpen ? 'PanelRightClose' : 'PanelRightOpen'}
              onToggle={() => {
                if (changesOpen) {
                  setCodeSidebarHidden(true);
                  return;
                }
                setWorkConversationFocus(false);
                setCodeSidebarTab('changes');
                setCodeSidebarHidden(false);
              }}
            />
          ) : null}
        </BottomBarSideGroup>
      );
    }
    if (!hasGitRepositories) return null;
    const changesOpen = !workConversationFocus && !codeSidebarHidden && codeSidebarTab === 'changes';
    return (
      <BottomBarSideGroup side="right">
        <BottomBarToggle
          label={changesOpen ? 'Ocultar alterações' : 'Mostrar alterações'}
          pressed={changesOpen}
          icon={changesOpen ? 'PanelRightClose' : 'PanelRightOpen'}
          onToggle={() => {
            if (changesOpen) {
              setCodeSidebarHidden(true);
              return;
            }
            setWorkConversationFocus(false);
            setCodeSidebarTab('changes');
            setCodeSidebarHidden(false);
          }}
        />
      </BottomBarSideGroup>
    );
  }

  return null;
}

export function projectWorkspaceContextFromPath(pathname: string, search: string) {
  const parts = pathname.split('/').filter(Boolean);
  const segment = parts[2];
  const activeTab = normalizeProjectWorkspaceTab(segment);
  const workView = segment === 'agencies' ? 'agencies' : new URLSearchParams(search).get('view');
  const harnessSubview = segment === 'harness' ? (parts[3] ?? null) : null;
  return { activeTab, workView, harnessSubview };
}
