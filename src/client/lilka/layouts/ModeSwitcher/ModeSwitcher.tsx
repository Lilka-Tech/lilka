import type { CSSProperties, KeyboardEvent } from 'react';
import { useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { APP_MODES, type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';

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

const containerStyle: CSSProperties = {
  position: 'fixed',
  bottom: 16,
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: 50,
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

export function ModeSwitcher() {
  const { mode, setMode } = useAppMode();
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

  return (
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
  );
}
