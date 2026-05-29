import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import {
  type ConsoleNavId,
  ConsoleSidebar,
  OPEN_COMMAND_PALETTE_EVENT,
  readStoredConsoleNav,
  writeStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { AiView } from './views/AiView';
import { AppearanceView } from './views/AppearanceView';
import { CommandPalette } from './views/CommandPalette';
import { CommandsView } from './views/CommandsView';
import { GitStatusView } from './views/GitStatusView';
import { ImprovementsView } from './views/ImprovementsView';
import { MarketView } from './views/MarketView';
import { McpView } from './views/McpView/McpView';
import { MemoriesView } from './views/MemoriesView';
import { RemoteAccessView } from './views/RemoteAccessView';
import { SkillsView } from './views/SkillsView';
import { ToolsView } from './views/ToolsView';
import { TriggersView } from './views/TriggersView';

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

/**
 * ConsolePage routes the Console surface between platform/configuration
 * views. Agent and agency management lives in Chat.
 */
export function ConsolePage() {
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
      <ConsoleSidebar value={consoleNav} onChange={handleNavChange} />
      <main style={mainStyle} aria-label="Conteúdo do Console">
        {consoleNav === 'skills' && <SkillsView />}
        {consoleNav === 'tools' && <ToolsView />}
        {consoleNav === 'mcp' && <McpView />}
        {consoleNav === 'commands' && <CommandsView />}
        {consoleNav === 'triggers' && <TriggersView />}
        {consoleNav === 'memories' && <MemoriesView />}
        {consoleNav === 'improvements' && <ImprovementsView />}
        {consoleNav === 'gitStatus' && <GitStatusView />}
        {consoleNav === 'market' && <MarketView />}
        {consoleNav === 'appearance' && <AppearanceView />}
        {consoleNav === 'ai' && <AiView />}
        {consoleNav === 'remoteAccess' && <RemoteAccessView />}
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={handleNavChange} onNavigateMode={handleModeChange} />
    </div>
  );
}
