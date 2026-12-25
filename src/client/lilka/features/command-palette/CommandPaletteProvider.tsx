import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Kbd } from '@/client/lilka/components/atoms/Kbd';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';
import { personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { appModePath } from '@/client/lilka/layouts/AppModeRail/app-mode-nav';
import { OPEN_NOTIFICATIONS_POPOVER_EVENT } from '@/client/lilka/lib/events';
import styles from './command-palette.module.css';
import type { CommandPaletteApi, PaletteCommand } from './types';

const CommandPaletteContext = createContext<CommandPaletteApi | null>(null);

const isEditable = (target: EventTarget | null): boolean => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || element.isContentEditable || Boolean(element.closest('.monaco-editor'));
};

const shortcutModifier = () => (typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl');

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [registered, setRegistered] = useState<PaletteCommand[]>([]);
  const registry = useRef(new Map<string, PaletteCommand>());

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((current) => !current), []);

  const register = useCallback((list: PaletteCommand[]) => {
    for (const command of list) registry.current.set(command.id, command);
    setRegistered([...registry.current.values()]);
    return () => {
      for (const command of list) registry.current.delete(command.id);
      setRegistered([...registry.current.values()]);
    };
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isPaletteShortcut =
        (event.metaKey || event.ctrlKey) && ((key === 'k' && !event.shiftKey && !isEditable(event.target)) || (key === 'p' && event.shiftKey));
      if (!isPaletteShortcut) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggle]);

  const api = useMemo<CommandPaletteApi>(() => ({ isOpen, open, close, toggle, register }), [isOpen, open, close, toggle, register]);

  return (
    <CommandPaletteContext.Provider value={api}>
      {children}
      <CommandPalette commands={registered} />
    </CommandPaletteContext.Provider>
  );
}

export function useCommandPalette(): CommandPaletteApi {
  const context = useContext(CommandPaletteContext);
  if (!context) throw new Error('useCommandPalette must be used within CommandPaletteProvider');
  return context;
}

function CommandPalette({ commands }: { commands: PaletteCommand[] }) {
  const { isOpen, close } = useCommandPalette();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
  }, [isOpen]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((command) => [command.label, command.group, ...(command.keywords ?? [])].join(' ').toLowerCase().includes(needle));
  }, [commands, query]);

  useEffect(() => {
    setActiveIndex((current) => (current >= filtered.length ? 0 : current));
  }, [filtered.length]);

  const active = filtered[activeIndex];

  useEffect(() => {
    if (!isOpen || !active) return;
    document.getElementById(`palette-option-${active.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, active]);

  const run = (command: PaletteCommand | undefined) => {
    if (!command) return;
    close();
    void command.run();
  };

  const move = (delta: number) => {
    if (!filtered.length) return;
    setActiveIndex((current) => (current + delta + filtered.length) % filtered.length);
  };

  let lastGroup: string | null = null;

  return (
    <Dialog
      open={isOpen}
      onClose={close}
      ariaLabel={uiText('commandPalette.title')}
      hideClose
      width={560}
      bodyClassName={styles.body}
      initialFocusRef={inputRef}
    >
      <div className={styles.searchRow}>
        <Icon name="Search" size="sm" aria-hidden="true" />
        <input
          ref={inputRef}
          className={styles.input}
          value={query}
          placeholder={uiText('commandPalette.placeholder')}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={active ? `palette-option-${active.id}` : undefined}
          aria-label={uiText('commandPalette.search.label')}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              move(1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              move(-1);
            } else if (event.key === 'Home') {
              event.preventDefault();
              setActiveIndex(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              setActiveIndex(Math.max(0, filtered.length - 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(active);
            }
          }}
        />
        <Kbd>{shortcutModifier()}K</Kbd>
      </div>
      <div id="command-palette-list" role="listbox" aria-label={uiText('commandPalette.commands.label')} className={styles.list}>
        {filtered.length === 0 ? <div className={styles.empty}>{uiText('commandPalette.empty')}</div> : null}
        {filtered.map((command, index) => {
          const showGroup = command.group !== lastGroup;
          lastGroup = command.group;
          return (
            <div key={command.id}>
              {showGroup ? <div className={styles.groupLabel}>{command.group}</div> : null}
              <button
                type="button"
                id={`palette-option-${command.id}`}
                role="option"
                aria-selected={index === activeIndex}
                data-active={index === activeIndex}
                className={styles.option}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => run(command)}
              >
                {command.icon ? <Icon name={command.icon} size="sm" aria-hidden="true" /> : null}
                <span className={styles.optionLabel}>{command.label}</span>
                {command.shortcut ? <span className={styles.shortcut}>{command.shortcut}</span> : null}
              </button>
            </div>
          );
        })}
      </div>
      <div className={styles.footer}>
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> {uiText('commandPalette.hint.navigate')}
        </span>
        <span>
          <Kbd>↵</Kbd> {uiText('commandPalette.hint.run')}
        </span>
        <span>
          <Kbd>{uiText('commandPalette.hint.esc')}</Kbd> {uiText('commandPalette.hint.close')}
        </span>
      </div>
    </Dialog>
  );
}

/**
 * Registers the built-in commands (navigation, appearance) in the palette.
 * Pages can register their own with `useCommandPalette().register`.
 */
export function DefaultCommandPaletteCommands() {
  const navigate = useNavigate();
  const { setMode } = useAppMode();
  const { theme, toggleTheme } = useTheme();
  const { register } = useCommandPalette();

  const commands = useMemo<PaletteCommand[]>(() => {
    const go = (path: string, mode?: Parameters<typeof setMode>[0]) => () => {
      if (mode) setMode(mode);
      navigate(path);
    };
    return [
      {
        id: 'nav.home',
        label: uiText('commandPalette.nav.home'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'Agents',
        run: go(projectsHubPath('home'), 'projects'),
      },
      {
        id: 'nav.projects',
        label: uiText('commandPalette.nav.projects'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'FolderOpen',
        run: go('/projects', 'projects'),
      },
      {
        id: 'nav.console',
        label: uiText('commandPalette.nav.console'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'Box',
        run: go(appModePath('console'), 'console'),
      },
      {
        id: 'nav.settings',
        label: uiText('commandPalette.nav.settings'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'Settings',
        run: go(appModePath('settings'), 'settings'),
      },
      {
        id: 'nav.notifications',
        label: uiText('commandPalette.nav.notifications'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'Bell',
        run: () => {
          window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_POPOVER_EVENT));
        },
      },
      {
        id: 'nav.marketplace',
        label: uiText('commandPalette.nav.marketplace'),
        group: uiText('commandPalette.group.navigate'),
        icon: 'Market',
        run: go(appModePath('marketplace'), 'marketplace'),
      },
      { id: 'nav.logs', label: uiText('commandPalette.nav.logs'), group: uiText('commandPalette.group.navigate'), icon: 'List', run: go('/logs') },
      {
        id: 'appearance.toggle',
        label: theme === 'dark' ? uiText('commandPalette.appearance.toggleLight') : uiText('commandPalette.appearance.toggleDark'),
        group: uiText('commandPalette.group.appearance'),
        icon: theme === 'dark' ? 'Sun' : 'Moon',
        run: toggleTheme,
      },
      {
        id: 'appearance.open',
        label: uiText('commandPalette.appearance.open'),
        group: uiText('commandPalette.group.appearance'),
        icon: 'Palette',
        run: go(projectsHubPath('marketplace', 'theme'), 'marketplace'),
      },
      {
        id: 'settings.account',
        label: uiText('commandPalette.settings.account'),
        group: uiText('commandPalette.group.appearance'),
        icon: 'User',
        run: go(personalSettingsPath('account'), 'settings'),
      },
    ];
  }, [navigate, setMode, theme, toggleTheme]);

  useEffect(() => register(commands), [commands, register]);
  return null;
}
