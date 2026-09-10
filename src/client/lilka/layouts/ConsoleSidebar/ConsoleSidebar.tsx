import type { CSSProperties } from 'react';
import { useCallback, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { CONSOLE_NAV_ITEMS, type ConsoleNavId, readStoredConsoleNav, writeStoredConsoleNav } from './ConsoleSidebar.helpers';

export interface ConsoleSidebarProps {
  /** Controlled nav value. When omitted the sidebar is self-managing. */
  value?: ConsoleNavId;
  /** Called whenever the user picks a nav item — receives the next id. */
  onChange?: (next: ConsoleNavId) => void;
}

const navListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  padding: '4px 8px',
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
};

const navItemBaseStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  height: 30,
  padding: '0 8px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  cursor: 'pointer',
  textAlign: 'left',
};

const navItemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
};

export function ConsoleSidebar({ value, onChange }: ConsoleSidebarProps = {}) {
  const [internalNav, setInternalNav] = useState<ConsoleNavId>(readStoredConsoleNav);
  const activeNav = value ?? internalNav;

  const handleSelectNav = useCallback(
    (id: ConsoleNavId) => {
      if (value === undefined) setInternalNav(id);
      writeStoredConsoleNav(id);
      onChange?.(id);
    },
    [onChange, value],
  );

  return (
    <WorkspaceSidebar title="Agent Stack" icon="Console" ariaLabel={uiText('layouts.agent.stack.navigation.8d04e1')}>
      <nav style={navListStyle} aria-label={uiText('layouts.agent.stack.navigation.8d04e1')}>
        {CONSOLE_NAV_ITEMS.map((item) => {
          const isActive = item.id === activeNav;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              style={{
                ...navItemBaseStyle,
                ...(isActive ? navItemActiveStyle : null),
              }}
            >
              <Icon name={item.icon} size="sm" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </WorkspaceSidebar>
  );
}
