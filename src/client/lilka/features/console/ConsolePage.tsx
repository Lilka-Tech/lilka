import type { CSSProperties } from 'react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  type ConsoleNavId,
  consoleSectionPath,
  DEFAULT_CONSOLE_NAV,
  parseConsoleNavFromParam,
  readStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { AcpView } from './views/AcpView/AcpView';
import { AiView } from './views/AiView';
import { AppearanceView } from './views/AppearanceView';
import { IntelligenceCatalogView } from './views/IntelligenceCatalogView';
import { KnowledgeLabsView } from './views/KnowledgeLabsView';
import { McpView } from './views/McpView/McpView';
import { MemoryView } from './views/MemoryView';
import { SkillsView } from './views/SkillsView';
import { PluginsView } from './views/PluginsView/PluginsView';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  backgroundColor: 'var(--lk-bg)',
  overflow: 'hidden',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
};

const emptyStateStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 20,
  color: 'var(--lk-fg-2)',
  textAlign: 'center',
  fontSize: 13,
};

const CONSOLE_NAV_LABELS: Record<ConsoleNavId, string> = {
  intelligence: 'Intelligence',
  knowledge: 'Knowledge',
  memory: 'Memory',
  skills: 'Skills',
  plugins: 'Plugins',
  mcp: 'MCP',
  acp: 'ACP',
  appearance: 'Appearance',
  ai: 'AI',
};

function renderConsoleView(nav: ConsoleNavId): ReactNode {
  switch (nav) {
    case 'intelligence':
      return <IntelligenceCatalogView />;
    case 'knowledge':
      return <KnowledgeLabsView />;
    case 'memory':
      return <MemoryView />;
    case 'skills':
      return <SkillsView />;
    case 'plugins':
      return <PluginsView />;
    case 'mcp':
      return <McpView />;
    case 'acp':
      return <AcpView />;
    case 'appearance':
      return <AppearanceView />;
    case 'ai':
      return <AiView />;
    default:
      return (
        <div style={emptyStateStyle} role="status">
          Select a Console section to continue.
        </div>
      );
  }
}

export function ConsolePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(() => parseConsoleNavFromParam(searchParams.get('nav')) ?? readStoredConsoleNav());
  const activeView = useMemo(() => renderConsoleView(consoleNav), [consoleNav]);

  useEffect(() => {
    const navFromParams = parseConsoleNavFromParam(searchParams.get('nav'));
    if (navFromParams) {
      setConsoleNav(navFromParams);
      return;
    }
    if (searchParams.get('nav')) {
      navigate(consoleSectionPath(DEFAULT_CONSOLE_NAV), { replace: true });
    }
  }, [navigate, searchParams]);

  return (
    <div style={rootStyle}>
      <main style={rootStyle} aria-label="Console">
        <section style={contentStyle} aria-label={CONSOLE_NAV_LABELS[consoleNav]}>
          {activeView}
        </section>
      </main>
    </div>
  );
}
