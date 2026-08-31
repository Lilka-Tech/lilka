import type { CSSProperties } from 'react';
import { lazy, type ReactNode, Suspense, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  type ConsoleNavId,
  consoleSectionPath,
  DEFAULT_CONSOLE_NAV,
  parseConsoleNavFromParam,
  readStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';

const AcpView = lazy(() => import('./views/AcpView/AcpView.js').then((module) => ({ default: module.AcpView })));
const AiView = lazy(() => import('./views/AiView/index.js').then((module) => ({ default: module.AiView })));
const AppearanceView = lazy(() => import('./views/AppearanceView/index.js').then((module) => ({ default: module.AppearanceView })));
const IntelligenceCatalogView = lazy(() => import('./views/IntelligenceCatalogView/index.js').then((module) => ({ default: module.IntelligenceCatalogView })));
const KnowledgeLabsView = lazy(() => import('./views/KnowledgeLabsView/index.js').then((module) => ({ default: module.KnowledgeLabsView })));
const McpView = lazy(() => import('./views/McpView/McpView.js').then((module) => ({ default: module.McpView })));
const MemoryView = lazy(() => import('./views/MemoryView/index.js').then((module) => ({ default: module.MemoryView })));
const SkillsView = lazy(() => import('./views/SkillsView/index.js').then((module) => ({ default: module.SkillsView })));
const PluginsView = lazy(() => import('./views/PluginsView/PluginsView.js').then((module) => ({ default: module.PluginsView })));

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
  let view: ReactNode;
  switch (nav) {
    case 'intelligence':
      view = <IntelligenceCatalogView />;
      break;
    case 'knowledge':
      view = <KnowledgeLabsView />;
      break;
    case 'memory':
      view = <MemoryView />;
      break;
    case 'skills':
      view = <SkillsView />;
      break;
    case 'plugins':
      view = <PluginsView />;
      break;
    case 'mcp':
      view = <McpView />;
      break;
    case 'acp':
      view = <AcpView />;
      break;
    case 'appearance':
      view = <AppearanceView />;
      break;
    case 'ai':
      view = <AiView />;
      break;
    default:
      return (
        <div style={emptyStateStyle} role="status">
          Select a Console section to continue.
        </div>
      );
  }
  return <Suspense fallback={<div style={emptyStateStyle}>Abrindo {CONSOLE_NAV_LABELS[nav]}.</div>}>{view}</Suspense>;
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
