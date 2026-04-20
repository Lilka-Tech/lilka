import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import {
  type ConsoleNavId,
  ConsoleSidebar,
  readStoredConsoleNav,
  readStoredSelectedAgencyId,
  writeStoredConsoleNav,
  writeStoredSelectedAgencyId,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { AgenciesView } from './views/AgenciesView';
import { AgentsView } from './views/AgentsView';
import { MarketView } from './views/MarketView';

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
 * The sidebar is used in *controlled* mode (we pass `value`/`onChange`) so
 * the page can react immediately to user clicks — the uncontrolled fallback
 * inside ConsoleSidebar keeps it usable on the foundation gallery page too.
 */
export function ConsolePage() {
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(readStoredSelectedAgencyId);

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

  return (
    <div style={rootStyle}>
      <ConsoleSidebar value={consoleNav} onChange={handleNavChange} selectedAgencyId={selectedAgencyId} onSelectAgency={handleSelectAgency} />
      <main style={mainStyle} aria-label="Conteúdo do Console">
        {consoleNav === 'agencies' && <AgenciesView selectedAgencyId={selectedAgencyId} onSelectAgency={handleSelectAgency} />}
        {consoleNav === 'agents' && <AgentsView />}
        {consoleNav === 'market' && <MarketView />}
      </main>
    </div>
  );
}
