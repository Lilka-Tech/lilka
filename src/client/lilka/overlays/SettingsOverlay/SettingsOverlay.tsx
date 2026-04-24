import { useEffect, useState } from 'react';
import { Button } from '../../components/atoms/Button/index.js';
import { Icon } from '../../components/atoms/Icon/index.js';
import { AboutTab } from './tabs/AboutTab.js';
import { BillingTab } from './tabs/BillingTab.js';
import { McpTab } from './tabs/McpTab.js';
import { ModelsTab } from './tabs/ModelsTab.js';
import { ProvidersTab } from './tabs/ProvidersTab.js';

type TabId = 'models' | 'providers' | 'mcp' | 'billing' | 'about';

interface TabDef {
  id: TabId;
  label: string;
  icon: 'Model' | 'Tool' | 'Web' | 'Settings' | 'Sparkles';
}

const TABS: TabDef[] = [
  { id: 'models', label: 'Modelos', icon: 'Model' },
  { id: 'providers', label: 'Providers', icon: 'Tool' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'billing', label: 'Billing', icon: 'Sparkles' },
  { id: 'about', label: 'Sobre', icon: 'Settings' },
];

export interface SettingsOverlayProps {
  onClose: () => void;
}

export function SettingsOverlay({ onClose }: SettingsOverlayProps) {
  const [tab, setTab] = useState<TabId>('models');

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'oklch(0.2 0.01 300 / 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
      }}
    >
      <button
        type="button"
        aria-label="Fechar configurações"
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          border: 0,
          background: 'transparent',
          cursor: 'default',
          padding: 0,
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
        style={{
          width: 'min(880px, 92vw)',
          height: 'min(560px, 80vh)',
          minHeight: 480,
          maxHeight: '80vh',
          background: 'var(--lk-panel)',
          border: '1px solid var(--lk-border)',
          borderRadius: 'var(--lk-r-lg)',
          boxShadow: 'var(--lk-sh-pop)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '14px 18px',
            borderBottom: '1px solid var(--lk-divider)',
          }}
        >
          <Icon name="Settings" size="md" />
          <div style={{ fontWeight: 600, fontSize: 14, flex: 1 }}>Configurações</div>
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar" onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </header>

        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          <nav
            style={{
              width: 180,
              flexShrink: 0,
              background: 'var(--lk-bg-2)',
              borderRight: '1px solid var(--lk-divider)',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {TABS.map((t) => {
              const active = t.id === tab;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 'var(--lk-r-sm)',
                    background: active ? 'var(--lk-panel)' : 'transparent',
                    border: 0,
                    boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)',
                    fontSize: 12.5,
                    fontWeight: active ? 600 : 500,
                    fontFamily: 'var(--lk-ff)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Icon name={t.icon} size="sm" />
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div style={{ flex: 1, overflow: 'auto', padding: 20, minWidth: 0 }}>
            {tab === 'models' ? <ModelsTab /> : null}
            {tab === 'providers' ? <ProvidersTab /> : null}
            {tab === 'mcp' ? <McpTab /> : null}
            {tab === 'billing' ? <BillingTab /> : null}
            {tab === 'about' ? <AboutTab /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
