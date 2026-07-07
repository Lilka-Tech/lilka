import { type CSSProperties, useState } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectGeneralSection } from './sections/ProjectGeneralSection';
import { ProjectHarnessSection } from './sections/ProjectHarnessSection';

type SettingsSection = 'general' | 'harness';

interface NavItem {
  id: SettingsSection;
  label: string;
  icon: IconName;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'general', label: 'Gerenciar', icon: 'Settings' },
  { id: 'harness', label: 'Harness', icon: 'FolderOpen' },
];

const containerStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  overflow: 'hidden',
};

const sidebarStyle: CSSProperties = {
  width: 200,
  minWidth: 200,
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  display: 'flex',
  flexDirection: 'column',
  padding: '12px 8px',
  gap: 2,
  overflow: 'auto',
};

const contentStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: 'auto',
  padding: 20,
};

const navItemBaseStyle: CSSProperties = {
  height: 32,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '0 12px',
  borderRadius: 6,
  fontSize: 12.5,
  fontWeight: 500,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  border: 'none',
  background: 'transparent',
  width: '100%',
  textAlign: 'left',
  transition: 'background 120ms ease',
};

const navItemActiveStyle: CSSProperties = {
  ...navItemBaseStyle,
  background: 'var(--lk-accent-soft)',
  color: 'var(--lk-accent)',
  fontWeight: 600,
};

const navItemHoverStyle: CSSProperties = {
  background: 'var(--lk-panel)',
};

export function ProjectSettingsPage() {
  const [activeSection, setActiveSection] = useState<SettingsSection>('general');
  const [hoveredItem, setHoveredItem] = useState<SettingsSection | null>(null);

  return (
    <div style={containerStyle}>
      <nav style={sidebarStyle} aria-label="Configurações do projeto">
        {NAV_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          const isHovered = hoveredItem === item.id && !isActive;

          return (
            <button
              key={item.id}
              type="button"
              style={{
                ...(isActive ? navItemActiveStyle : navItemBaseStyle),
                ...(isHovered ? navItemHoverStyle : {}),
              }}
              onClick={() => setActiveSection(item.id)}
              onMouseEnter={() => setHoveredItem(item.id)}
              onMouseLeave={() => setHoveredItem(null)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon name={item.icon} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div style={contentStyle}>
        {activeSection === 'general' && <ProjectGeneralSection />}
        {activeSection === 'harness' && <ProjectHarnessSection />}
      </div>
    </div>
  );
}
