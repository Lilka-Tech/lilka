import { Command } from 'cmdk';
import type { CSSProperties } from 'react';
import { useEffect } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Kbd } from '@/client/lilka/components/atoms/Kbd';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';
import type { Theme } from '@/client/lilka/contexts/ThemeContext';
import type { ConsoleNavId } from '@/client/lilka/layouts/ConsoleSidebar';
import { trpc } from '@/client/lilka/service';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (nav: ConsoleNavId) => void;
  onSelectAgency: (agencyId: string) => void;
  onNewAgency: () => void;
  onNewTest: () => void;
  onPublish: () => void;
  onNavigateMode: (mode: AppMode) => void;
  onOpenSettings: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  zenMode: boolean;
  onToggleZenMode: () => void;
  canAct: boolean;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'start center',
  paddingTop: 96,
  zIndex: 80,
};

const dialogStyle: CSSProperties = {
  width: 520,
  maxWidth: '94vw',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  position: 'relative',
  zIndex: 1,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 12px',
  fontSize: 12.5,
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  borderRadius: 6,
};

const groupHeadingStyle: CSSProperties = {
  padding: '8px 12px 4px',
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
};

const APP_MODE_ITEMS: Array<{ id: AppMode; label: string; icon: 'Console' | 'Chat' | 'Cowork' | 'CodeM' }> = [
  { id: 'console', label: 'Console', icon: 'Console' },
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'cowork', label: 'Cowork', icon: 'Cowork' },
  { id: 'code', label: 'Code', icon: 'CodeM' },
];

/**
 * CommandPalette — the Console's ⌘K launcher. Built on top of `cmdk`
 * (already in deps) to keep keyboard navigation, filtering and selection
 * wired by default. Lists agencies, nav destinations and the handful of
 * editor-only actions the parent controls via props.
 */
export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onSelectAgency,
  onNewAgency,
  onNewTest,
  onPublish,
  onNavigateMode,
  onOpenSettings,
  theme,
  onToggleTheme,
  zenMode,
  onToggleZenMode,
  canAct,
}: CommandPaletteProps) {
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { enabled: open });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const agencies = agenciesQuery.data ?? [];

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label="Fechar command palette" onClick={onClose} style={backdropButtonStyle} />
      <div style={dialogStyle} role="dialog" aria-modal="true" aria-label="Command palette do Console">
        <Command label="Buscar no Console" style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--lk-border)' }}>
            <Icon name="Search" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
            <Command.Input
              autoFocus
              placeholder="Buscar agências, agentes ou ações…"
              style={{
                flex: 1,
                border: 0,
                outline: 'none',
                background: 'transparent',
                fontSize: 13,
                color: 'var(--lk-fg)',
                fontFamily: 'var(--lk-ff)',
              }}
            />
            <Kbd>esc</Kbd>
          </div>

          <Command.List style={{ maxHeight: 360, overflowY: 'auto', padding: '4px 6px 10px' }}>
            <Command.Empty style={{ padding: '18px 12px', color: 'var(--lk-fg-3)', fontSize: 12 }}>Nada encontrado.</Command.Empty>

            <Command.Group heading="Ir para">
              <div style={groupHeadingStyle}>Ir para</div>
              <Command.Item
                onSelect={() => {
                  onNavigate('agencies');
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Agency" size="sm" />
                <span>Agências</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onNavigate('agents');
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Agents" size="sm" />
                <span>Agentes</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onNavigate('skills');
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Sparkles" size="sm" />
                <span>Skills</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onNavigate('triggers');
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Bolt" size="sm" />
                <span>Triggers</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onNavigate('market');
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Market" size="sm" />
                <span>Marketplace</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Modos">
              <div style={groupHeadingStyle}>Modos</div>
              {APP_MODE_ITEMS.map((item) => (
                <Command.Item
                  key={item.id}
                  value={`modo ${item.label}`}
                  onSelect={() => {
                    onNavigateMode(item.id);
                    onClose();
                  }}
                  style={itemStyle}
                >
                  <Icon name={item.icon} size="sm" />
                  <span>{item.label}</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Ações">
              <div style={groupHeadingStyle}>Ações</div>
              <Command.Item
                onSelect={() => {
                  onNewAgency();
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Plus" size="sm" />
                <span>Nova agência</span>
              </Command.Item>
              {canAct && (
                <>
                  <Command.Item
                    onSelect={() => {
                      onNewTest();
                      onClose();
                    }}
                    style={itemStyle}
                  >
                    <Icon name="PlayO" size="sm" />
                    <span>Nova execução</span>
                  </Command.Item>
                  <Command.Item
                    onSelect={() => {
                      onPublish();
                      onClose();
                    }}
                    style={itemStyle}
                  >
                    <Icon name="Check" size="sm" />
                    <span>Publicar versão</span>
                  </Command.Item>
                </>
              )}
              <Command.Item
                value={`tema ${theme === 'dark' ? 'claro light' : 'escuro dark'}`}
                onSelect={() => {
                  onToggleTheme();
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name={theme === 'dark' ? 'Sun' : 'Moon'} size="sm" />
                <span>{theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}</span>
              </Command.Item>
              <Command.Item
                value={`modo foco zen ${zenMode ? 'sair desativar' : 'entrar ativar'}`}
                onSelect={() => {
                  onToggleZenMode();
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name={zenMode ? 'Minimize' : 'Eye'} size="sm" />
                <span>{zenMode ? 'Sair do modo foco' : 'Entrar no modo foco'}</span>
              </Command.Item>
              <Command.Item
                value="configuracoes settings preferencias providers modelos mcp"
                onSelect={() => {
                  onOpenSettings();
                  onClose();
                }}
                style={itemStyle}
              >
                <Icon name="Settings" size="sm" />
                <span>Configurações</span>
              </Command.Item>
            </Command.Group>

            {agencies.length > 0 && (
              <Command.Group heading="Agências">
                <div style={groupHeadingStyle}>Agências</div>
                {agencies.map((a) => (
                  <Command.Item
                    key={a.id}
                    value={`agencia ${a.name} ${a.description ?? ''}`}
                    onSelect={() => {
                      onSelectAgency(a.id);
                      onClose();
                    }}
                    style={itemStyle}
                  >
                    <Icon name="Agency" size="sm" />
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--lk-fg-4)' }}>{a.steps?.length ?? 0} steps</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
