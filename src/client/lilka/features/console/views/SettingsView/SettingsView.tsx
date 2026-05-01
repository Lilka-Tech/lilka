import type { CSSProperties, KeyboardEvent } from 'react';
import { useRef, useState } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { AppTab } from './tabs/AppTab';
import { ModelsTab } from './tabs/ModelsTab';
import { ProvidersTab } from './tabs/ProvidersTab';

type SettingsTabId = 'appearance' | 'models' | 'providers';

interface SettingsTab {
  id: SettingsTabId;
  label: string;
  icon: IconName;
}

const TABS: readonly SettingsTab[] = [
  { id: 'appearance', label: 'Aparência', icon: 'Settings' },
  { id: 'models', label: 'Modelos', icon: 'Model' },
  { id: 'providers', label: 'Providers', icon: 'Tool' },
];

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const headerStyle: CSSProperties = {
  padding: '18px 22px 14px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const tabButtonStyle: CSSProperties = {
  height: 32,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  padding: '0 10px',
  border: 0,
  borderRadius: 8,
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
  cursor: 'pointer',
};

export function SettingsView() {
  const [tab, setTab] = useState<SettingsTabId>('appearance');
  const tabRefs = useRef<Map<SettingsTabId, HTMLButtonElement>>(new Map());
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentId: SettingsTabId) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const currentIndex = TABS.findIndex((item) => item.id === currentId);
    const nextIndex = event.key === 'ArrowRight' ? (currentIndex + 1) % TABS.length : (currentIndex - 1 + TABS.length) % TABS.length;
    const nextId = TABS[nextIndex].id;
    setTab(nextId);
    tabRefs.current.get(nextId)?.focus();
  };

  return (
    <section style={rootStyle} aria-label="Configurações do Console">
      <header style={headerStyle}>
        <Icon name="Settings" size="md" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 650 }}>Configurações</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Temas, ícones, modelos e providers.</div>
        </div>
      </header>

      <div
        style={{ padding: '12px 22px 0', display: 'flex', gap: 4, borderBottom: '1px solid var(--lk-border)' }}
        role="tablist"
        aria-label="Seções de configurações"
      >
        {TABS.map((item) => {
          const active = item.id === tab;
          const tabId = `settings-tab-${item.id}`;
          const panelId = `settings-panel-${item.id}`;
          return (
            <button
              key={item.id}
              ref={(el) => {
                if (el) tabRefs.current.set(item.id, el);
                else tabRefs.current.delete(item.id);
              }}
              id={tabId}
              type="button"
              role="tab"
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => handleTabKeyDown(event, item.id)}
              aria-controls={panelId}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              style={{
                ...tabButtonStyle,
                background: active ? 'var(--lk-panel)' : 'transparent',
                color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                marginBottom: 10,
              }}
            >
              <Icon name={item.icon} size="sm" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        id={`settings-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${tab}`}
        style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 22 }}
      >
        {tab === 'appearance' ? <AppTab /> : null}
        {tab === 'models' ? <ModelsTab /> : null}
        {tab === 'providers' ? <ProvidersTab /> : null}
      </div>
    </section>
  );
}
