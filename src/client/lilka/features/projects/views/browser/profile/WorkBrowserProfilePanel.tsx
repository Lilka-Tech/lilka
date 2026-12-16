import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { AgentAuditTab } from './AgentAuditTab';
import { BookmarksTab } from './BookmarksTab';
import { BrowserImportWizardTab } from './BrowserImportWizardTab';
import { CookiesInspectorTab } from './CookiesInspectorTab';
import { ProfileOverviewTab } from './ProfileOverviewTab';

export type WorkBrowserProfileTabId = 'overview' | 'bookmarks' | 'import' | 'cookies' | 'audit';

const tabButtonStyle = (active: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 10px',
  borderRadius: 6,
  border: active ? '1px solid var(--lk-accent)' : '1px solid transparent',
  background: active ? 'var(--lk-accent-soft)' : 'transparent',
  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
  fontSize: 12,
  fontWeight: active ? 600 : 500,
  cursor: 'pointer',
});

export function WorkBrowserProfilePanel({
  projectId,
  initialTab = 'overview',
  onProfileMutated,
  onReloadTabs,
  onOpenUrl,
}: {
  projectId: string;
  initialTab?: WorkBrowserProfileTabId;
  onProfileMutated?: () => void;
  onReloadTabs?: () => void;
  onOpenUrl?: (url: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<WorkBrowserProfileTabId>(initialTab);
  const desktopAvailable = Boolean(window.electronAPI?.workBrowserProfile);

  return (
    <Stack gap={12}>
      <Inline gap={4} wrap role="tablist" aria-label={uiText('browser.profile.title')}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          style={tabButtonStyle(activeTab === 'overview')}
          onClick={() => setActiveTab('overview')}
        >
          <Icon name="User" size="sm" />
          {uiText('browser.profile.tab.overview')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'bookmarks'}
          style={tabButtonStyle(activeTab === 'bookmarks')}
          onClick={() => setActiveTab('bookmarks')}
        >
          <Icon name="Star" size="sm" />
          {uiText('browser.profile.tab.bookmarks')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'import'}
          style={tabButtonStyle(activeTab === 'import')}
          onClick={() => setActiveTab('import')}
        >
          <Icon name="Download" size="sm" />
          {uiText('browser.profile.tab.import')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'cookies'}
          style={tabButtonStyle(activeTab === 'cookies')}
          onClick={() => setActiveTab('cookies')}
        >
          <Icon name="Lock" size="sm" />
          {uiText('browser.profile.tab.cookies')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          style={tabButtonStyle(activeTab === 'audit')}
          onClick={() => setActiveTab('audit')}
        >
          <Icon name="Activity" size="sm" />
          {uiText('browser.profile.tab.audit')}
        </button>
      </Inline>

      <div>
        {activeTab === 'bookmarks' ? (
          <BookmarksTab projectId={projectId} onOpenUrl={onOpenUrl} onMutated={onProfileMutated} />
        ) : !desktopAvailable ? (
          <Text as="p" size={12} tone="muted" role="status" style={{ padding: 12 }}>
            {uiText('browser.profile.desktopOnly')}
          </Text>
        ) : activeTab === 'overview' ? (
          <ProfileOverviewTab projectId={projectId} onProfileMutated={onProfileMutated} />
        ) : activeTab === 'import' ? (
          <BrowserImportWizardTab projectId={projectId} onImported={onProfileMutated} onReloadTabs={onReloadTabs} />
        ) : activeTab === 'cookies' ? (
          <CookiesInspectorTab projectId={projectId} onMutated={onProfileMutated} />
        ) : (
          <AgentAuditTab projectId={projectId} />
        )}
      </div>
    </Stack>
  );
}
