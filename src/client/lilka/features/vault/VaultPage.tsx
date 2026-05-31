// @ts-nocheck
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { type ConsoleNavId, OPEN_COMMAND_PALETTE_EVENT, readStoredConsoleNav, writeStoredConsoleNav } from '@/client/lilka/layouts/ConsoleSidebar';
import { CONSOLE_NAV_ITEMS } from '@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { AiView } from '../console/views/AiView';
import { AppearanceView } from '../console/views/AppearanceView';
import { CommandPalette } from '../console/views/CommandPalette';
import { CommandsView } from '../console/views/CommandsView';
import { ImprovementsView } from '../console/views/ImprovementsView';
import { MarketView } from '../console/views/MarketView';
import { McpView } from '../console/views/McpView/McpView';
import { MemoriesView } from '../console/views/MemoriesView';
import { SkillsView } from '../console/views/SkillsView';
import { TriggersView } from '../console/views/TriggersView';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
};

const mainStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
};

const subNavStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '4px 8px',
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
};

const subNavItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  height: 30,
  padding: '0 8px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left' as const,
};

const subNavItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

export function VaultPage() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const handleNavChange = useCallback((next: ConsoleNavId) => {
    setConsoleNav(next);
    writeStoredConsoleNav(next);
  }, []);

  const handleModeChange = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(`/${next}`);
    },
    [navigate, setMode],
  );

  useEffect(() => {
    const openPalette = () => setPaletteOpen(true);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, openPalette);
    return () => {
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, openPalette);
    };
  }, []);

  return (
    <div style={rootStyle}>
      <WorkspaceSidebar title="Vault" icon="Box" ariaLabel="Navegação do Vault">
        <nav style={subNavStyle} aria-label="Sub-navegação Vault">
          {CONSOLE_NAV_ITEMS.map((item) => {
            const isActive = item.id === consoleNav;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{ ...subNavItemStyle, ...(isActive ? subNavItemActiveStyle : {}) }}
              >
                <Icon name={item.icon} size="sm" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </WorkspaceSidebar>
      <main style={mainStyle} aria-label="Conteúdo do Vault">
        {consoleNav === 'skills' && <SkillsView />}
        {consoleNav === 'mcp' && <McpView />}
        {consoleNav === 'commands' && <CommandsView />}
        {consoleNav === 'triggers' && <TriggersView />}
        {consoleNav === 'memories' && <MemoriesView />}
        {consoleNav === 'improvements' && <ImprovementsView />}
        {consoleNav === 'market' && <MarketView />}
        {consoleNav === 'appearance' && <AppearanceView />}
        {consoleNav === 'ai' && <AiView />}
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={handleNavChange} onNavigateMode={handleModeChange} />
    </div>
  );
}
