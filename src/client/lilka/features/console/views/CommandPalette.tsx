import { Command } from 'cmdk';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useEffect, useRef } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Kbd } from '@/client/lilka/components/atoms/Kbd';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';
import { ALL_APP_MODE_NAV_ITEMS } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { CONSOLE_NAV_ITEMS, type ConsoleNavId } from '@/client/lilka/layouts/ConsoleSidebar';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (nav: ConsoleNavId) => void;
  onNavigateMode: (mode: AppMode) => void;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'start center',
  padding: 'min(96px, 12vh) 12px 12px',
  zIndex: 80,
  overflowY: 'auto',
  boxSizing: 'border-box',
};

const dialogStyle: CSSProperties = {
  width: 'min(520px, calc(100vw - 24px))',
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'calc(100dvh - 24px)',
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
  minHeight: 44,
  padding: '8px 10px',
  boxSizing: 'border-box',
  fontSize: 13,
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  borderRadius: 6,
  minWidth: 0,
  outlineOffset: -2,
};

const groupHeadingStyle: CSSProperties = {
  display: 'block',
  padding: '10px 10px 5px',
  fontSize: 11,
  letterSpacing: 0,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
};

const itemIconStyle: CSSProperties = {
  width: 24,
  height: 24,
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-3)',
  display: 'grid',
  placeItems: 'center',
  flexShrink: 0,
};

const itemTextStyle: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemHintStyle: CSSProperties = {
  marginLeft: 'auto',
  flexShrink: 0,
  color: 'var(--lk-fg-4)',
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  maxWidth: '35%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const screenReaderOnlyStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const APP_MODE_ITEMS: Array<{ id: AppMode; label: string; icon: IconName }> = ALL_APP_MODE_NAV_ITEMS.map(({ id, label, icon }) => ({ id, label, icon }));
const CONSOLE_ITEM_SEARCH: Partial<Record<ConsoleNavId, string>> = {
  skills: 'skills comandos slash agentes instrucoes',
  mcp: 'mcp model context protocol servidores tools',
  commands: 'commands comandos reutilizaveis slash prompts',
  goals: 'metas objetivos loops iteracoes persistentes',
  browserSessions: 'browser navegador browse cli sessoes login headless screenshot',
  triggers: 'triggers gatilhos pastas watcher automacao',
  memories: 'memories memorias contexto persistente',
  appearance: 'aparencia temas icones cores vscode symbols dracula',
  ai: 'ai modelos providers model provider inteligencia artificial llm',
};

/**
 * CommandPalette: the Agent Stack Cmd+K launcher. Built on top of `cmdk`
 * (already in deps) to keep keyboard navigation, filtering and selection
 * wired by default. Lists Console destinations and cross-mode shortcuts.
 */
export function CommandPalette({ open, onClose, onNavigate, onNavigateMode }: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusFrame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', onKey);
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;

    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => element.offsetParent !== null);

    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
      return;
    }

    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleDialogKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return (
    <div style={backdropStyle}>
      <div aria-hidden="true" onClick={onClose} style={backdropButtonStyle} />
      <div
        ref={dialogRef}
        style={dialogStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-palette-title"
        aria-describedby="command-palette-description"
        onKeyDownCapture={handleDialogKeyDownCapture}
        onKeyDown={handleDialogKeyDown}
      >
        <h2 id="command-palette-title" style={screenReaderOnlyStyle}>
          Paleta de comandos do Agent Stack
        </h2>
        <p id="command-palette-description" style={screenReaderOnlyStyle}>
          Busque destinos do Console, modos principais e ações de configuração. Use as setas para navegar e Enter para abrir.
        </p>
        <Command label="Buscar no Agent Stack" style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--lk-border)' }}>
            <Icon name="Search" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
            <Command.Input
              ref={inputRef}
              autoFocus
              aria-label="Buscar destino ou ação"
              placeholder="Buscar destino ou ação"
              style={{
                flex: 1,
                minWidth: 0,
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

          <Command.List style={{ maxHeight: 'min(360px, calc(100dvh - 112px))', overflowY: 'auto', padding: '4px 6px 10px' }}>
            <Command.Empty style={{ padding: '20px 12px', color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.45 }}>
              Nenhum destino encontrado. Tente buscar por "MCP", "Aparência", "Agents" ou "Projects".
            </Command.Empty>

            <Command.Group heading={<span style={groupHeadingStyle}>Agent Stack</span>}>
              {CONSOLE_NAV_ITEMS.map((item) => (
                <Command.Item
                  key={item.id}
                  value={`${item.label} ${CONSOLE_ITEM_SEARCH[item.id] ?? ''}`}
                  aria-label={`Abrir ${item.label} no Agent Stack`}
                  onSelect={() => {
                    onNavigate(item.id);
                    onClose();
                  }}
                  style={itemStyle}
                >
                  <span style={itemIconStyle}>
                    <Icon name={item.icon} size="sm" />
                  </span>
                  <span style={itemTextStyle}>{item.label}</span>
                  <span style={itemHintStyle}>console</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading={<span style={groupHeadingStyle}>Modos</span>}>
              {APP_MODE_ITEMS.map((item) => (
                <Command.Item
                  key={item.id}
                  value={`modo ${item.label}`}
                  aria-label={`Abrir modo ${item.label}`}
                  onSelect={() => {
                    onNavigateMode(item.id);
                    onClose();
                  }}
                  style={itemStyle}
                >
                  <span style={itemIconStyle}>
                    <Icon name={item.icon} size="sm" />
                  </span>
                  <span style={itemTextStyle}>{item.label}</span>
                  <span style={itemHintStyle}>modo</span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
