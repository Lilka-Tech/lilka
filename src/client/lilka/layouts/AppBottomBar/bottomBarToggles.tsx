import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';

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

export function BottomBarLeftToggles({ activeTab, brokerView }: { activeTab: ProjectWorkspaceTab; brokerView?: string | null }) {
  const {
    chatSidebarHidden,
    toggleChatSidebarHidden,
    agenciesSidebarHidden,
    toggleAgenciesSidebarHidden,
    harnessNavigationHidden,
    toggleHarnessNavigationHidden,
    coworkChatHidden,
    toggleCoworkChatHidden,
  } = useWorkspaceChrome();

  if (activeTab === 'broker') {
    if (brokerView === 'agencies') {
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
          label={chatSidebarHidden ? 'Mostrar lista de conversas' : 'Ocultar lista de conversas'}
          pressed={!chatSidebarHidden}
          icon={chatSidebarHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={toggleChatSidebarHidden}
        />
      </BottomBarSideGroup>
    );
  }

  if (activeTab === 'harness') {
    return (
      <BottomBarSideGroup side="left">
        <BottomBarToggle
          label={harnessNavigationHidden ? 'Mostrar seleção do Workshop' : 'Ocultar seleção do Workshop'}
          pressed={!harnessNavigationHidden}
          icon={harnessNavigationHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={toggleHarnessNavigationHidden}
        />
      </BottomBarSideGroup>
    );
  }

  if (activeTab === 'code') {
    return (
      <BottomBarSideGroup side="left">
        <BottomBarToggle
          label={coworkChatHidden ? 'Mostrar painel do Cowork' : 'Ocultar painel do Cowork'}
          pressed={!coworkChatHidden}
          icon={coworkChatHidden ? 'PanelLeftOpen' : 'PanelLeftClose'}
          onToggle={toggleCoworkChatHidden}
        />
      </BottomBarSideGroup>
    );
  }

  return <div className="lk-electron-bottombar__side lk-electron-bottombar__side--left" style={sideGroupStyle} />;
}

export function BottomBarRightToggles({
  activeTab,
  hasGitRepositories = false,
}: {
  activeTab: ProjectWorkspaceTab;
  brokerView?: string | null;
  hasGitRepositories?: boolean;
}) {
  const { codeSidebarHidden, codeSidebarTab, setCodeSidebarHidden, setCodeSidebarTab, toggleCodeSidebarHidden } = useWorkspaceChrome();

  if (activeTab === 'broker') {
    if (!hasGitRepositories) return null;
    const changesOpen = !codeSidebarHidden && codeSidebarTab === 'changes';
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
            setCodeSidebarTab('changes');
            setCodeSidebarHidden(false);
          }}
        />
      </BottomBarSideGroup>
    );
  }

  if (activeTab === 'code') {
    return (
      <BottomBarSideGroup side="right">
        <BottomBarToggle
          label={codeSidebarHidden ? 'Mostrar painel lateral' : 'Ocultar painel lateral'}
          pressed={!codeSidebarHidden}
          icon={codeSidebarHidden ? 'PanelRightOpen' : 'PanelRightClose'}
          onToggle={toggleCodeSidebarHidden}
        />
      </BottomBarSideGroup>
    );
  }

  return null;
}

export function projectWorkspaceContextFromPath(pathname: string, search: string) {
  const parts = pathname.split('/').filter(Boolean);
  const segment = parts[2];
  const activeTab: ProjectWorkspaceTab =
    segment === 'broker' || segment === 'code' || segment === 'harness'
      ? segment
      : segment === 'chat' || segment === 'agencies'
        ? 'broker'
        : segment === 'workshop' || segment === 'settings' || segment === 'memories' || segment === 'providers' || segment === 'recordings'
          ? 'harness'
          : segment === 'cowork'
            ? 'code'
            : 'broker';
  const brokerView = segment === 'agencies' ? 'agencies' : new URLSearchParams(search).get('view');
  return { activeTab, brokerView };
}
