import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { writeWorkBrowserHomeUrl } from '../workBrowserFavoritesStorage';
import type { WorkBrowserProfileConfig, WorkBrowserProfileStats, WorkBrowserUserAgentMode } from '../workBrowserProfile.types';

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-panel, var(--lk-bg-2))',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const statBoxStyle: CSSProperties = {
  flex: 1,
  minWidth: 96,
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProfileOverviewTab({ projectId, onProfileMutated }: { projectId: string; onProfileMutated?: () => void }) {
  const api = window.electronAPI?.workBrowserProfile;
  const [config, setConfig] = useState<WorkBrowserProfileConfig | null>(null);
  const [stats, setStats] = useState<WorkBrowserProfileStats | null>(null);
  const [label, setLabel] = useState('');
  const [homeUrl, setHomeUrl] = useState('');
  const [userAgentMode, setUserAgentMode] = useState<WorkBrowserUserAgentMode>('chrome_compatible');
  const [customUserAgent, setCustomUserAgent] = useState('');
  const [agentAccessEnabled, setAgentAccessEnabled] = useState(true);
  const [blockedDomainsText, setBlockedDomainsText] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [webMcpStatus, setWebMcpStatus] = useState<{
    enabled: boolean;
    requested: boolean;
    environmentOverride: boolean;
    restartRequired: boolean;
  } | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    const [nextConfig, nextStats, nextWebMcp] = await Promise.all([
      api.get(projectId),
      api.stats(projectId),
      window.electronAPI?.getWorkBrowserWebMcpStatus?.().catch(() => null) ?? Promise.resolve(null),
    ]);
    setConfig(nextConfig);
    setStats(nextStats);
    setLabel(nextConfig.label ?? '');
    setHomeUrl(nextConfig.homeUrl ?? '');
    setUserAgentMode(nextConfig.userAgentMode);
    setCustomUserAgent(nextConfig.customUserAgent ?? '');
    setAgentAccessEnabled(!nextConfig.agentAccessPaused);
    setBlockedDomainsText(nextConfig.blockedAgentDomains.join('\n'));
    if (nextWebMcp) setWebMcpStatus(nextWebMcp);
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!api) return;
    setSaving(true);
    setStatusMessage(null);
    try {
      const blockedAgentDomains = blockedDomainsText
        .split(/[\n,]/)
        .map((entry) => entry.trim())
        .filter(Boolean);
      const updated = await api.update(projectId, {
        label,
        homeUrl: homeUrl.trim() || null,
        userAgentMode,
        customUserAgent,
        agentAccessPaused: !agentAccessEnabled,
        blockedAgentDomains,
      });
      writeWorkBrowserHomeUrl(projectId, updated.homeUrl);
      setConfig(updated);
      setStatusMessage(uiText('browser.profile.saved'));
      onProfileMutated?.();
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async (scope: Parameters<NonNullable<typeof api>['clear']>[1]) => {
    if (!api) return;
    setStatusMessage(null);
    await api.clear(projectId, scope);
    await load();
    setStatusMessage(uiText('browser.profile.cleared'));
    onProfileMutated?.();
  };

  return (
    <Stack gap={12}>
      <div style={cardStyle}>
        <Inline justify="between" align="center" gap={8} wrap>
          <Inline gap={6} align="center">
            <Icon name="Lock" size="sm" style={{ color: 'var(--lk-accent)' }} />
            <Text size={12} weight={600}>
              {uiText('browser.profile.isolatedBadge')}
            </Text>
          </Inline>
          {stats ? (
            <Chip tone={config?.agentAccessPaused ? 'err' : 'ok'}>{config?.agentAccessPaused ? uiText('browser.profile.agentPaused') : stats.partition}</Chip>
          ) : null}
        </Inline>

        {stats ? (
          <Inline gap={8} wrap>
            <div style={statBoxStyle}>
              <Text size={10} tone="muted">
                {uiText('browser.profile.cookiesCount')}
              </Text>
              <Text size={14} weight={600}>
                {stats.cookieCount}
              </Text>
            </div>
            <div style={statBoxStyle}>
              <Text size={10} tone="muted">
                {uiText('browser.profile.domainsCount')}
              </Text>
              <Text size={14} weight={600}>
                {stats.domainCount}
              </Text>
            </div>
            <div style={statBoxStyle}>
              <Text size={10} tone="muted">
                {uiText('browser.profile.diskUsage')}
              </Text>
              <Text size={14} weight={600}>
                {formatBytes(stats.diskBytes)}
              </Text>
            </div>
          </Inline>
        ) : null}

        {config?.lastImport ? (
          <Text size={11} tone="muted">
            {`${config.lastImport.sourceLabel} (${config.lastImport.profileName}) — ${config.lastImport.cookies} ${uiText('browser.stats.cookies')}, ${config.lastImport.bookmarks} ${uiText('browser.stats.bookmarks')}, ${config.lastImport.history} ${uiText('browser.stats.history')}`}
          </Text>
        ) : null}
      </div>

      <div style={cardStyle}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Text size={11} weight={500}>
            {uiText('browser.profile.label')}
          </Text>
          <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder={uiText('browser.profile.labelPlaceholder')} style={inputStyle} />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Text size={11} weight={500}>
            {uiText('browser.profile.homeUrl')}
          </Text>
          <input
            value={homeUrl}
            onChange={(event) => setHomeUrl(event.target.value)}
            placeholder={uiText('browser.profile.homeUrlPlaceholder')}
            style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Text size={11} weight={500}>
            {uiText('browser.profile.userAgentMode')}
          </Text>
          <select value={userAgentMode} onChange={(event) => setUserAgentMode(event.target.value as WorkBrowserUserAgentMode)} style={inputStyle}>
            <option value="chrome_compatible">{uiText('browser.profile.uaChrome')}</option>
            <option value="electron_default">{uiText('browser.profile.uaElectron')}</option>
            <option value="custom">{uiText('browser.profile.uaCustom')}</option>
          </select>
        </label>

        {userAgentMode === 'custom' ? (
          <input
            value={customUserAgent}
            onChange={(event) => setCustomUserAgent(event.target.value)}
            placeholder={uiText('browser.profile.customUaPlaceholder')}
            style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
          />
        ) : null}
      </div>

      <div style={cardStyle}>
        <Text size={12} weight={600}>
          {uiText('browser.profile.agentPolicyTitle')}
        </Text>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={agentAccessEnabled} onChange={(event) => setAgentAccessEnabled(event.target.checked)} />
          <Text size={12}>{uiText('browser.profile.agentAccessEnabled')}</Text>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <Text size={11} tone="muted">
            {uiText('browser.profile.blockedDomains')}
          </Text>
          <textarea
            rows={2}
            value={blockedDomainsText}
            onChange={(event) => setBlockedDomainsText(event.target.value)}
            placeholder={uiText('browser.profile.blockedDomainsPlaceholder')}
            style={{ ...inputStyle, minHeight: 54, height: 'auto', padding: 8, fontFamily: 'var(--lk-ff-mono)', resize: 'vertical' }}
          />
        </label>

        {webMcpStatus ? (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={webMcpStatus.requested}
              disabled={webMcpStatus.environmentOverride}
              onChange={(event) => {
                void window.electronAPI?.setWorkBrowserWebMcpEnabled?.(event.target.checked).then(setWebMcpStatus);
              }}
            />
            <Text size={11} tone="muted">
              {uiText('browser.webmcp.enableExperimental')}
              {webMcpStatus.restartRequired ? ` (${uiText('browser.webmcp.restartRequired')})` : ''}
            </Text>
          </label>
        ) : null}

        <Inline justify="between" align="center" gap={8}>
          <Text size={11} tone="muted" role="status">
            {statusMessage ?? ''}
          </Text>
          <Button variant="primary" size="sm" onClick={() => void handleSave()} disabled={saving}>
            <Icon name="Save" size="sm" />
            {uiText('browser.profile.save')}
          </Button>
        </Inline>
      </div>

      <div style={cardStyle}>
        <Text size={12} weight={600}>
          {uiText('browser.profile.clearSection')}
        </Text>
        <Inline gap={6} wrap>
          <Button variant="ghost" size="sm" onClick={() => void handleClear({ cache: true })}>
            {uiText('browser.profile.clearCache')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleClear({ cookies: true })}>
            {uiText('browser.profile.clearCookies')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleClear({ storage: true })}>
            {uiText('browser.profile.clearStorage')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void handleClear({ history: true })}>
            {uiText('browser.profile.clearHistory')}
          </Button>
          <Button variant="ghost" size="sm" style={{ color: 'var(--lk-danger, #e5484d)' }} onClick={() => setResetConfirmOpen(true)}>
            <Icon name="Trash" size="sm" />
            {uiText('browser.profile.resetAll')}
          </Button>
        </Inline>
      </div>

      <ConfirmDialog
        isOpen={resetConfirmOpen}
        title={uiText('browser.profile.resetConfirmTitle')}
        message={uiText('browser.profile.resetConfirmMessage')}
        confirmLabel={uiText('browser.profile.resetAll')}
        onConfirm={() => {
          setResetConfirmOpen(false);
          void handleClear({ all: true });
        }}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </Stack>
  );
}
