import { useState } from 'react';
import { TopBar, type TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { consolePanelContentStyle, consolePanelStyle, consoleTabSectionsCss, consoleViewRootStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { ModelsTab } from '../SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '../SettingsView/tabs/ProvidersTab';

type AiTabId = 'models' | 'providers';

const TABS: TopBarTabDef[] = [
  { id: 'models', label: 'Models', icon: 'Model', panelId: 'ai-panel-models' },
  { id: 'providers', label: 'Providers', icon: 'Tool', panelId: 'ai-panel-providers' },
];

export function AiView() {
  const [tab, setTab] = useState<AiTabId>('models');
  const activeTab = TABS.find((item) => item.id === tab);

  return (
    <section style={consoleViewRootStyle} aria-label="AI">
      <TopBar ariaLabel="AI sections" tabs={TABS} activeTab={tab} onTabChange={(id) => setTab(id as AiTabId)} />

      <div id={`ai-panel-${tab}`} role="tabpanel" aria-label={`${activeTab?.label ?? 'AI'}`} style={consolePanelStyle}>
        <div className="lk-console-tab-sections" style={consolePanelContentStyle}>
          <style>{consoleTabSectionsCss}</style>
          {tab === 'models' ? <ModelsTab /> : null}
          {tab === 'providers' ? <ProvidersTab /> : null}
        </div>
      </div>
    </section>
  );
}
