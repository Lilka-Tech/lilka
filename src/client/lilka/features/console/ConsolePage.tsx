import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import {
  type ConsoleNavId,
  ConsoleSidebar,
  OPEN_COMMAND_PALETTE_EVENT,
  OPEN_NEW_AGENCY_EVENT,
  OPEN_SETTINGS_EVENT,
  readStoredConsoleNav,
  readStoredSelectedAgencyId,
  writeStoredConsoleNav,
  writeStoredSelectedAgencyId,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { AgenciesView } from './views/AgenciesView';
import { AgentsView } from './views/AgentsView';
import { CommandPalette } from './views/CommandPalette';
import { MarketView } from './views/MarketView';
import { NewAgencyDialog } from './views/NewAgencyDialog';
import { SkillsView } from './views/SkillsView';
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
 * ConsolePage — routes the Console surface between its three sub-views
 * (Agências / Agentes / Marketplace). State is mirrored into
 * `lilka:consoleNav` + `lilka:selectedAgencyId` via ConsoleSidebar
 * helpers so navigation survives full-page reloads and the sidebar stays
 * in sync even when rendered elsewhere.
 *
 * Also hosts the Console-level overlays that the sidebar and top-bar feed
 * into:
 *   - `CommandPalette` (opened by ⌘K or the sidebar search shortcut event)
 *   - `NewAgencyDialog` (opened by the sidebar `+` button via custom event
 *     OR by the palette's "Nova agência" action)
 */
export function ConsolePage() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const { theme, toggleTheme } = useTheme();
  const { zenMode, toggleZenMode } = useWorkspaceChrome();
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(readStoredSelectedAgencyId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);

  const handleNavChange = useCallback((next: ConsoleNavId) => {
    setConsoleNav(next);
    writeStoredConsoleNav(next);
  }, []);

  const handleSelectAgency = useCallback((id: string) => {
    setSelectedAgencyId(id);
    writeStoredSelectedAgencyId(id);
    // Clicking an agency from the sidebar always pivots us to the Agências view.
    setConsoleNav('agencies');
    writeStoredConsoleNav('agencies');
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
    const openNewAgency = () => setNewAgencyOpen(true);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, openPalette);
    window.addEventListener(OPEN_NEW_AGENCY_EVENT, openNewAgency);
    return () => {
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, openPalette);
      window.removeEventListener(OPEN_NEW_AGENCY_EVENT, openNewAgency);
    };
  }, []);

  return (
    <div style={rootStyle}>
      {!zenMode && <ConsoleSidebar value={consoleNav} onChange={handleNavChange} />}
      <main style={mainStyle} aria-label="Conteúdo do Console">
        {consoleNav === 'agencies' && (
          <AgenciesView selectedAgencyId={selectedAgencyId} onSelectAgency={handleSelectAgency} onNewAgency={() => setNewAgencyOpen(true)} zenMode={zenMode} />
        )}
        {consoleNav === 'agents' && <AgentsView onOpenSkills={() => handleNavChange('skills')} />}
        {consoleNav === 'skills' && <SkillsView />}
        {consoleNav === 'triggers' && <TriggersView />}
        {consoleNav === 'market' && <MarketView />}
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavChange}
        onSelectAgency={handleSelectAgency}
        onNewAgency={() => setNewAgencyOpen(true)}
        onNewTest={() => {
          // These two actions are handled by AgenciesView via events on the top bar.
          // The palette defers to that by routing to the agencies tab first.
          handleNavChange('agencies');
        }}
        onPublish={() => {
          handleNavChange('agencies');
        }}
        onNavigateMode={handleModeChange}
        onOpenSettings={() => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT))}
        theme={theme}
        onToggleTheme={toggleTheme}
        zenMode={zenMode}
        onToggleZenMode={toggleZenMode}
        canAct={!!selectedAgencyId}
      />
      {newAgencyOpen && <NewAgencyDialog onClose={() => setNewAgencyOpen(false)} onCreated={handleSelectAgency} />}
    </div>
  );
}
