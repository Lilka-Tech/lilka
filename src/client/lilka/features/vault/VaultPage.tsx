import type { CSSProperties } from 'react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { appModePath } from '@/client/lilka/layouts/AppModeRail/AppModeRail';
import { type ConsoleNavId, OPEN_COMMAND_PALETTE_EVENT, readStoredConsoleNav, writeStoredConsoleNav } from '@/client/lilka/layouts/ConsoleSidebar';
import { CONSOLE_NAV_ITEMS } from '@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { AiView } from '../console/views/AiView';
import { AnalyticsView } from '../console/views/AnalyticsView';
import { AppearanceView } from '../console/views/AppearanceView';
import { CommandPalette } from '../console/views/CommandPalette';
import { CommandsView } from '../console/views/CommandsView';
import { ImprovementsView } from '../console/views/ImprovementsView';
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
  minHeight: 44,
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
  minWidth: 0,
};

const subNavItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

const headerStyle: CSSProperties = {
  minHeight: 56,
  padding: '10px 20px',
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
  color: 'var(--lk-accent)',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 22%, var(--lk-border))',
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
};

const descriptionStyle: CSSProperties = {
  margin: '2px 0 0',
  color: 'var(--lk-fg-2)',
  fontSize: 12,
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
  minHeight: 44,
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

const vaultResponsiveCss = `
  .lk-vault-nav-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lk-vault-mobile-nav::-webkit-scrollbar {
    height: 6px;
  }

  .lk-vault-mobile-nav::-webkit-scrollbar-thumb {
    background: var(--lk-border-strong);
    border-radius: 999px;
  }

  @media (max-width: 900px) {
    .lk-vault-main {
      width: 100%;
    }

    .lk-vault-header {
      min-height: auto !important;
      padding: 10px 12px !important;
      align-items: flex-start !important;
    }

    .lk-vault-description {
      max-width: 68vw;
    }

    .lk-vault-mobile-nav {
      display: flex !important;
    }

    .lk-vault-header-actions {
      padding-top: 1px;
    }

    .lk-vault-header-actions .lk-btn {
      min-width: 44px;
      min-height: 44px;
    }
  }

  @media (max-width: 560px) {
    .lk-vault-header {
      gap: 8px !important;
    }

    .lk-vault-header-icon {
      display: none !important;
    }

    .lk-vault-description {
      max-width: 56vw;
    }

    .lk-vault-command-label {
      display: none;
    }
  }
`;

const VAULT_NAV_META: Record<ConsoleNavId, { label: string; description: string }> = {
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
    description: 'Acompanhe sugestões aplicáveis ao produto e ao repositório.',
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

function renderConsoleView(nav: ConsoleNavId): ReactNode {
  switch (nav) {
    case 'skills':
      return <SkillsView />;
    case 'mcp':
      return <McpView />;
    case 'commands':
      return <CommandsView />;
    case 'triggers':
      return <TriggersView />;
    case 'memories':
      return <MemoriesView />;
    case 'improvements':
      return <ImprovementsView />;
    case 'appearance':
      return <AppearanceView />;
    case 'ai':
      return <AiView />;
    case 'analytics':
      return <AnalyticsView />;
    default:
      return (
        <div style={emptyStateStyle} role="status">
          Selecione uma área do Vault para continuar.
        </div>
      );
  }
}

export function VaultPage() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const [consoleNav, setConsoleNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const activeMeta = VAULT_NAV_META[consoleNav];
  const activeView = useMemo(() => renderConsoleView(consoleNav), [consoleNav]);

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
      <style>{vaultResponsiveCss}</style>
      <WorkspaceSidebar title="Vault" icon="Box" ariaLabel="Navegação do Vault">
        <nav style={subNavStyle} aria-label="Áreas do Vault">
          {CONSOLE_NAV_ITEMS.map((item) => {
            const isActive = item.id === consoleNav;
            const itemMeta = VAULT_NAV_META[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{ ...subNavItemStyle, ...(isActive ? subNavItemActiveStyle : {}) }}
              >
                <Icon name={item.icon} size="sm" style={{ flexShrink: 0 }} />
                <span className="lk-vault-nav-label">{itemMeta.label}</span>
              </button>
            );
          })}
        </nav>
      </WorkspaceSidebar>
      <main className="lk-vault-main" style={mainStyle} aria-label="Conteúdo do Vault">
        <header className="lk-vault-header" style={headerStyle}>
          <div style={headerCopyStyle}>
            <div className="lk-vault-header-icon" style={headerIconStyle} aria-hidden="true">
              <Icon name={CONSOLE_NAV_ITEMS.find((item) => item.id === consoleNav)?.icon ?? 'Box'} size="sm" />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1 style={titleStyle}>{activeMeta.label}</h1>
              <p className="lk-vault-description" style={descriptionStyle}>
                {activeMeta.description}
              </p>
            </div>
          </div>
          <div className="lk-vault-header-actions" style={headerActionsStyle}>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Terminal" size="sm" />}
              style={{ minHeight: 44 }}
              onClick={openCommandPalette}
              aria-label="Abrir paleta do Agent Stack"
            >
              <span className="lk-vault-command-label">Abrir paleta</span>
            </Button>
          </div>
        </header>
        <nav className="lk-vault-mobile-nav" style={mobileNavStyle} aria-label="Áreas do Vault">
          {CONSOLE_NAV_ITEMS.map((item) => {
            const isActive = item.id === consoleNav;
            const itemMeta = VAULT_NAV_META[item.id];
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
