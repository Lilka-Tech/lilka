import type { CSSProperties } from 'react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { appModePath } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import {
  type ConsoleNavId,
  OPEN_COMMAND_PALETTE_EVENT,
  parseConsoleNavFromParam,
  readStoredConsoleNav,
  writeStoredConsoleNav,
} from '@/client/lilka/layouts/ConsoleSidebar';
import { CONSOLE_NAV_ITEMS } from '@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { AiView } from './views/AiView';
import { AnalyticsView } from './views/AnalyticsView';
import { AppearanceView } from './views/AppearanceView';
import { BrowserSessionsView } from './views/BrowserSessionsView';
import { CommandPalette } from './views/CommandPalette';
import { CommandsView } from './views/CommandsView';
import { GoalsView } from './views/GoalsView';
import { ImprovementsView } from './views/ImprovementsView';
import { McpView } from './views/McpView/McpView';
import { MemoriesView } from './views/MemoriesView';
import { SkillsView } from './views/SkillsView';
import { TriggersView } from './views/TriggersView';

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'row',
  height: '100%',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
};

const mainStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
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
  minHeight: 32,
  padding: '0 8px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left' as const,
  minWidth: 0,
};

const subNavItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-fg)',
  fontWeight: 600,
};

const headerStyle: CSSProperties = {
  minHeight: 52,
  padding: '8px 20px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  boxSizing: 'border-box',
  flexShrink: 0,
};

const headerCopyStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
};

const headerIconStyle: CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 8,
  display: 'grid',
  placeItems: 'center',
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-fg)',
  border: '1px solid var(--lk-border)',
  flexShrink: 0,
};

const titleStyle: CSSProperties = {
  margin: 0,
  color: 'var(--lk-fg)',
  fontSize: 14,
  lineHeight: 1.3,
  fontWeight: 650,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

const descriptionStyle: CSSProperties = {
  margin: '2px 0 0',
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  lineHeight: 1.4,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const headerActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexShrink: 0,
};

const mobileNavStyle: CSSProperties = {
  display: 'none',
  flexShrink: 0,
  gap: 6,
  padding: '8px 12px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  overflowX: 'auto',
  scrollbarWidth: 'thin',
};

const mobileNavButtonStyle: CSSProperties = {
  minHeight: 32,
  padding: '0 10px',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 8,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  flex: '0 0 auto',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  background: 'transparent',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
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

const consoleResponsiveCss = `
  .lk-console-nav-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lk-console-mobile-nav::-webkit-scrollbar {
    height: 6px;
  }

  .lk-console-mobile-nav::-webkit-scrollbar-thumb {
    background: var(--lk-border-strong);
    border-radius: 999px;
  }

  @media (max-width: 900px) {
    .lk-console-main {
      width: 100%;
    }

    .lk-console-header {
      min-height: auto !important;
      padding: 10px 12px !important;
      align-items: flex-start !important;
    }

    .lk-console-description {
      max-width: 68vw;
    }

    .lk-console-mobile-nav {
      display: flex !important;
    }

    .lk-console-header-actions {
      padding-top: 1px;
    }

    .lk-console-header-actions .lk-btn {
      min-width: 44px;
      min-height: 44px;
    }
  }

  @media (max-width: 560px) {
    .lk-console-header {
      gap: 8px !important;
    }

    .lk-console-header-icon {
      display: none !important;
    }

    .lk-console-description {
      max-width: 56vw;
    }

    .lk-console-command-label {
      display: none;
    }
  }
`;

const CONSOLE_NAV_META: Record<ConsoleNavId, { label: string; description: string }> = {
  skills: {
    label: 'Skills',
    description: 'Crie, organize e edite capacidades locais do workspace.',
  },
  mcp: {
    label: 'Servidores MCP',
    description: 'Configure conexões, ferramentas e endpoints usados pelos agentes.',
  },
  commands: {
    label: 'Comandos',
    description: 'Revise ações rápidas disponíveis no Console.',
  },
  goals: {
    label: 'Metas',
    description: 'Acompanhe objetivos persistentes com execução em loop limitado.',
  },
  browserSessions: {
    label: 'Sessões Browser',
    description: 'Gerencie sessões persistidas para automação via browse CLI.',
  },
  triggers: {
    label: 'Triggers',
    description: 'Gerencie automações que disparam fluxos e agentes.',
  },
  memories: {
    label: 'Memórias',
    description: 'Inspecione contexto persistido e fontes usadas pelo workspace.',
  },
  improvements: {
    label: 'Melhorias',
    description: 'Propostas do Improvement Manager, agendamento Self Improvement e aprovação automática.',
  },
  appearance: {
    label: 'Aparência',
    description: 'Ajuste tema, densidade visual e preferências de leitura.',
  },
  ai: {
    label: 'Modelos de IA',
    description: 'Revise provedores e opções de execução dos agentes.',
  },
  analytics: {
    label: 'Analytics',
    description: 'Métricas de execução, tokens e desempenho dos agentes.',
  },
};

function renderConsoleView(nav: ConsoleNavId, initialProposalId: string | null, initialTriggerId: string | null): ReactNode {
  switch (nav) {
    case 'skills':
      return <SkillsView />;
    case 'mcp':
      return <McpView />;
    case 'commands':
      return <CommandsView />;
    case 'goals':
      return <GoalsView />;
    case 'browserSessions':
      return <BrowserSessionsView />;
    case 'triggers':
      return <TriggersView initialTriggerId={initialTriggerId} />;
    case 'memories':
      return <MemoriesView />;
    case 'improvements':
      return <ImprovementsView initialProposalId={initialProposalId} />;
    case 'appearance':
      return <AppearanceView />;
    case 'ai':
      return <AiView />;
    case 'analytics':
      return <AnalyticsView />;
    default:
      return (
        <div style={emptyStateStyle} role="status">
          Selecione uma área do Console para continuar.
        </div>
      );
  }
}

export function ConsolePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setMode } = useAppMode();
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(() => parseConsoleNavFromParam(searchParams.get('nav')) ?? readStoredConsoleNav());
  const initialProposalId = searchParams.get('proposal');
  const initialTriggerId = searchParams.get('trigger');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const activeMeta = CONSOLE_NAV_META[consoleNav];
  const activeView = useMemo(() => renderConsoleView(consoleNav, initialProposalId, initialTriggerId), [consoleNav, initialProposalId, initialTriggerId]);

  useEffect(() => {
    const navFromParams = parseConsoleNavFromParam(searchParams.get('nav'));
    if (navFromParams) setConsoleNav(navFromParams);
  }, [searchParams]);

  const handleNavChange = useCallback((next: ConsoleNavId) => {
    setConsoleNav(next);
    writeStoredConsoleNav(next);
  }, []);

  const handleModeChange = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(appModePath(next));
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

  const openCommandPalette = useCallback(() => {
    setPaletteOpen(true);
  }, []);

  return (
    <div style={rootStyle}>
      <style>{consoleResponsiveCss}</style>
      <WorkspaceSidebar title="Console" icon="Box" ariaLabel="Navegação do Console">
        <nav style={subNavStyle} aria-label="Áreas do Console">
          {CONSOLE_NAV_ITEMS.map((item) => {
            const isActive = item.id === consoleNav;
            const itemMeta = CONSOLE_NAV_META[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{ ...subNavItemStyle, ...(isActive ? subNavItemActiveStyle : {}) }}
              >
                <Icon name={item.icon} size="sm" style={{ flexShrink: 0 }} />
                <span className="lk-console-nav-label">{itemMeta.label}</span>
              </button>
            );
          })}
        </nav>
      </WorkspaceSidebar>
      <main className="lk-console-main" style={mainStyle} aria-label="Conteúdo do Console">
        <header className="lk-console-header" style={headerStyle}>
          <div style={headerCopyStyle}>
            <div className="lk-console-header-icon" style={headerIconStyle} aria-hidden="true">
              <Icon name={CONSOLE_NAV_ITEMS.find((item) => item.id === consoleNav)?.icon ?? 'Box'} size="sm" />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 style={titleStyle}>{activeMeta.label}</h1>
              <p className="lk-console-description" style={descriptionStyle}>
                {activeMeta.description}
              </p>
            </div>
          </div>
          <div className="lk-console-header-actions" style={headerActionsStyle}>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Terminal" size="sm" />}
              style={{ minHeight: 44 }}
              onClick={openCommandPalette}
              aria-label="Abrir paleta do Console"
            >
              <span className="lk-console-command-label">Abrir paleta</span>
            </Button>
          </div>
        </header>
        <nav className="lk-console-mobile-nav" style={mobileNavStyle} aria-label="Áreas do Console">
          {CONSOLE_NAV_ITEMS.map((item) => {
            const isActive = item.id === consoleNav;
            const itemMeta = CONSOLE_NAV_META[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{
                  ...mobileNavButtonStyle,
                  ...(isActive
                    ? {
                        background: 'var(--lk-panel)',
                        borderColor: 'color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
                        color: 'var(--lk-accent)',
                      }
                    : null),
                }}
              >
                <Icon name={item.icon} size="sm" />
                <span>{itemMeta.label}</span>
              </button>
            );
          })}
        </nav>
        <section style={contentStyle} aria-label={activeMeta.label}>
          {activeView}
        </section>
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={handleNavChange} onNavigateMode={handleModeChange} />
    </div>
  );
}
