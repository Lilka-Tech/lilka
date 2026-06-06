// @ts-nocheck
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ModelsTab } from '../SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '../SettingsView/tabs/ProvidersTab';

type AiTabId = 'models' | 'providers';

const TABS: readonly TopBarTabDef[] = [
  { id: 'models', label: 'Modelos', icon: 'Model', panelId: 'ai-panel-models' },
  { id: 'providers', label: 'Providers', icon: 'Tool', panelId: 'ai-panel-providers' },
];

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const panelShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  overflowX: 'hidden',
  padding: 22,
};

const TAB_HELP: Record<AiTabId, string> = {
  models: 'Sincronize modelos dos providers configurados ou registre nomes custom para uso em agentes.',
  providers: 'Configure endpoints e credenciais que os modelos usam durante execução.',
};

export function AiView() {
  const [tab, setTab] = useState<AiTabId>('models');
  const activeTab = TABS.find((item) => item.id === tab);

  return (
    <section style={rootStyle} aria-label="AI do Agent Stack">
      <TopBar
        icon="Model"
        title="AI"
        subtitle="Modelos e providers usados por agentes e workflows."
        tabs={TABS}
        activeTab={tab}
        onTabChange={(id) => setTab(id as AiTabId)}
        ariaLabel="Seções de AI"
      />

      <div id={`ai-panel-${tab}`} role="tabpanel" aria-label={`${activeTab?.label ?? 'AI'} de AI`} style={panelShellStyle}>
        <InlineStatus role="note" icon={tab === 'models' ? 'Model' : 'Tool'} style={{ marginBottom: 14, color: 'var(--lk-fg-2)' }}>
          {TAB_HELP[tab]}
        </InlineStatus>
        {tab === 'models' ? <ModelsTab /> : null}
        {tab === 'providers' ? <ProvidersTab /> : null}
      </div>
    </section>
  );
}
