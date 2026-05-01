import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import {
  type ConsoleNavId,
  ConsoleSidebar,
  OPEN_COMMAND_PALETTE_EVENT,
  OPEN_NEW_AGENCY_EVENT,
  readStoredConsoleNav,
  readStoredSelectedAgencyId,
  writeStoredConsoleNav,
  writeStoredSelectedAgencyId,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { AgenciesView } from './views/AgenciesView';
import { AgentsView } from './views/AgentsView';
import { AiView } from './views/AiView';
import { AppearanceView } from './views/AppearanceView';
import { CommandPalette } from './views/CommandPalette';
import { MarketView } from './views/MarketView';
import { McpView } from './views/McpView/McpView';
import { NewAgencyDialog } from './views/NewAgencyDialog';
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
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(readStoredSelectedAgencyId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newAgencyOpen, setNewAgencyOpen] = useState(false);
  const [newExecutionRequestKey, setNewExecutionRequestKey] = useState(0);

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
      <ConsoleSidebar value={consoleNav} onChange={handleNavChange} />
      <main style={mainStyle} aria-label="Conteúdo do Console">
        {consoleNav === 'agencies' && (
          <AgenciesView
            selectedAgencyId={selectedAgencyId}
            onSelectAgency={handleSelectAgency}
            onNewAgency={() => setNewAgencyOpen(true)}
            newExecutionRequestKey={newExecutionRequestKey}
          />
        )}
        {consoleNav === 'agents' && <AgentsView onOpenSkills={() => handleNavChange('skills')} />}
        {consoleNav === 'skills' && <SkillsView />}
        {consoleNav === 'tools' && <ToolsView />}
        {consoleNav === 'mcp' && <McpView />}
        {consoleNav === 'triggers' && <TriggersView />}
        {consoleNav === 'market' && <MarketView />}
        {consoleNav === 'appearance' && <AppearanceView />}
        {consoleNav === 'ai' && <AiView />}
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavChange}
        onSelectAgency={handleSelectAgency}
        onNewAgency={() => setNewAgencyOpen(true)}
        onNewTest={() => {
          handleNavChange('agencies');
          setNewExecutionRequestKey((current) => current + 1);
        }}
        onPublish={() => {
          handleNavChange('agencies');
        }}
        onNavigateMode={handleModeChange}
        canAct={!!selectedAgencyId}
      />
      {newAgencyOpen && <NewAgencyDialog onClose={() => setNewAgencyOpen(false)} onCreated={handleSelectAgency} />}
    </div>
  );
}
