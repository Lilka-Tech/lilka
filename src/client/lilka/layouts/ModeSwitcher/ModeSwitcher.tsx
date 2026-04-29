import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { APP_MODES, type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useTheme } from '@/client/lilka/contexts/ThemeContext';

interface ModeDescriptor {
  id: AppMode;
  label: string;
  icon: IconName;
}

const MODES: readonly ModeDescriptor[] = [
  { id: 'console', label: 'Console', icon: 'Console' },
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'cowork', label: 'Cowork', icon: 'Cowork' },
  { id: 'code', label: 'Code', icon: 'CodeM' },
];

const SHORTCUT_MODES: readonly AppMode[] = MODES.map((entry) => entry.id);

export const MODE_SWITCHER_HEIGHT = 56;

const slotStyle: CSSProperties = {
  flexShrink: 0,
  height: MODE_SWITCHER_HEIGHT,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 16px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  zIndex: 50,
};

const containerStyle: CSSProperties = {
  display: 'flex',
  gap: 3,
  padding: 4,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-pop)',
  backdropFilter: 'blur(8px)',
};

const baseButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 32,
  padding: '0 12px',
  border: 'none',
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
  cursor: 'pointer',
  transition: 'background 0.12s, color 0.12s',
};

const activeButtonStyle: CSSProperties = {
  background: 'var(--lk-accent)',
  color: '#fff',
};

const inactiveButtonStyle: CSSProperties = {
  background: 'transparent',
  color: 'var(--lk-fg-3)',
};

const utilityButtonStyle: CSSProperties = {
  ...baseButtonStyle,
  width: 32,
  padding: 0,
  justifyContent: 'center',
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-3)',
  border: '1px solid var(--lk-border)',
  boxShadow: 'var(--lk-sh-1)',
};

export function ModeSwitcher() {
  const { mode, setMode } = useAppMode();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(`/${next}`);
    },
    [navigate, setMode],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const total = APP_MODES.length;
      const nextIndex = (currentIndex + delta + total) % total;
      const nextMode = MODES[nextIndex]?.id;
      if (!nextMode) return;
      goTo(nextMode);
      buttonRefs.current[nextIndex]?.focus();
    },
    [goTo],
  );

  useEffect(() => {
    // Alt/Option+1..4 global shortcut. `event.code` is layout-independent and
    // avoids macOS Option-character quirks (¡ ™ £ ¢). Skip while typing.
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey) return;
      if (event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const match = /^Digit([1-4])$/.exec(event.code);
      if (!match) return;
      const index = Number(match[1]) - 1;
      const nextMode = SHORTCUT_MODES[index];
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  return (
    <div style={slotStyle}>
      <button
        type="button"
        aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
        data-tip={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
        onClick={toggleTheme}
        style={utilityButtonStyle}
      >
        <Icon name={theme === 'dark' ? 'Sun' : 'Moon'} size="sm" />
      </button>
      <div role="tablist" aria-label="Modos do aplicativo" style={containerStyle}>
        {MODES.map((entry, index) => {
          const isActive = entry.id === mode;
          return (
            <button
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-keyshortcuts={`Alt+${index + 1}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => goTo(entry.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              style={{
                ...baseButtonStyle,
                ...(isActive ? activeButtonStyle : inactiveButtonStyle),
              }}
            >
              <Icon name={entry.icon} size="sm" />
              <span>{entry.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
