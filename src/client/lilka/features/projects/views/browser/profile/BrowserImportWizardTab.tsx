import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { importWorkBrowserBookmarkTree } from '../workBrowserFavoritesStorage';
import type { BrowserImportPreview, BrowserImportResult, BrowserImportSelection, DetectedExternalBrowserSource } from '../workBrowserProfile.types';

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  background: 'var(--lk-panel, var(--lk-bg-2))',
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};

const sourceButtonStyle = (selected: boolean, disabled: boolean): CSSProperties => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 4,
  padding: '8px 10px',
  borderRadius: 7,
  border: selected ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.55 : 1,
  minWidth: 118,
  textAlign: 'left',
});

export function BrowserImportWizardTab({ projectId, onImported, onReloadTabs }: { projectId: string; onImported?: () => void; onReloadTabs?: () => void }) {
  const api = window.electronAPI?.workBrowserProfile;
  const [sources, setSources] = useState<DetectedExternalBrowserSource[]>([]);
  const [selectedBrowserId, setSelectedBrowserId] = useState<DetectedExternalBrowserSource['browserId'] | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [selection, setSelection] = useState<BrowserImportSelection>({
    cookies: true,
    bookmarks: true,
    history: true,
    localStorage: true,
    includeExpiredCookies: false,
  });
  const [preview, setPreview] = useState<BrowserImportPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [domainSearch, setDomainSearch] = useState('');
  const [selectedDomains, setSelectedDomains] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BrowserImportResult | null>(null);

  const loadSources = useCallback(async () => {
    if (!api) return;
    const detected = await api.detectBrowsers(projectId);
    setSources(detected);
    const firstAvailable = detected.find((source) => source.available) ?? detected[0] ?? null;
    if (firstAvailable && !selectedBrowserId) {
      setSelectedBrowserId(firstAvailable.browserId);
      setSelectedProfileId(firstAvailable.profiles[0]?.id ?? '');
    }
  }, [api, projectId, selectedBrowserId]);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const activeSource = useMemo(() => sources.find((s) => s.browserId === selectedBrowserId) ?? null, [selectedBrowserId, sources]);

  const handleSelectSource = (source: DetectedExternalBrowserSource) => {
    setSelectedBrowserId(source.browserId);
    setSelectedProfileId(source.profiles[0]?.id ?? '');
    setPreview(null);
    setSelectedDomains(new Set());
    setResult(null);
  };

  const handlePreview = async () => {
    if (!api || !activeSource || !selectedProfileId) return;
    setPreviewLoading(true);
    setResult(null);
    try {
      const next = await api.previewImport({
        browserId: activeSource.browserId,
        profileId: selectedProfileId,
        selection,
      });
      setPreview(next);
      setSelectedDomains(new Set());
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!api || !activeSource || !selectedProfileId) return;
    setImporting(true);
    try {
      const res = await api.executeImport({
        projectId,
        browserId: activeSource.browserId,
        profileId: selectedProfileId,
        selection: {
          ...selection,
          ...(selectedDomains.size > 0 ? { domainFilter: [...selectedDomains] } : {}),
        },
      });
      if (res.bookmarksTree.length > 0) {
        importWorkBrowserBookmarkTree(projectId, res.bookmarksTree, `${activeSource.displayName} (${res.profileName})`);
      }
      setResult(res);
      onImported?.();
    } finally {
      setImporting(false);
    }
  };

  const handleFileImport = async () => {
    if (!api) return;
    const filePath = await api.pickImportFile();
    if (!filePath) return;
    setImporting(true);
    try {
      const res = await api.importFile({
        projectId,
        filePath,
        kind: 'auto',
      });
      if (res.bookmarksTree.length > 0) {
        importWorkBrowserBookmarkTree(projectId, res.bookmarksTree, res.profileName);
      }
      setResult(res);
      onImported?.();
    } finally {
      setImporting(false);
    }
  };

  const filteredDomains = useMemo(() => {
    if (!preview) return [];
    const q = domainSearch.trim().toLowerCase();
    return q ? preview.domains.filter((entry) => entry.domain.includes(q)) : preview.domains;
  }, [domainSearch, preview]);

  return (
    <Stack gap={12}>
      <Text size={11} tone="muted">
        {uiText('browser.import.subtitle')}
      </Text>

      <div style={cardStyle}>
        <Text size={12} weight={600}>
          {uiText('browser.import.sourceBrowser')}
        </Text>
        <Inline gap={8} wrap>
          {sources.map((source) => (
            <button
              key={source.browserId}
              type="button"
              disabled={!source.available}
              onClick={() => handleSelectSource(source)}
              style={sourceButtonStyle(selectedBrowserId === source.browserId, !source.available)}
            >
              <Text size={12} weight={600}>
                {source.displayName}
              </Text>
              <Text size={10} tone="muted">
                {!source.available
                  ? uiText('browser.import.notDetected')
                  : source.accessStatus === 'needs_full_disk_access'
                    ? uiText('browser.import.needsFda')
                    : `${source.profiles.length} ${uiText('browser.import.sourceProfile').toLowerCase()}(s)`}
              </Text>
            </button>
          ))}
        </Inline>

        {activeSource?.accessStatus === 'needs_full_disk_access' ? (
          <Inline gap={8} align="center" wrap style={{ padding: 8, borderRadius: 6, background: 'var(--lk-bg)', border: '1px solid var(--lk-border)' }}>
            <Icon name="TriangleAlert" size="sm" style={{ color: 'var(--lk-warn, #d97706)' }} />
            <Text size={11} style={{ flex: 1 }}>
              {activeSource.accessDetail || uiText('browser.import.needsFda')}
            </Text>
            <Button variant="ghost" size="sm" onClick={() => void api?.openFullDiskAccessSettings()}>
              {uiText('browser.import.openFda')}
            </Button>
          </Inline>
        ) : null}

        {activeSource && activeSource.profiles.length > 0 ? (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Text size={11} weight={500}>
              {uiText('browser.import.sourceProfile')}
            </Text>
            <select
              value={selectedProfileId}
              onChange={(event) => {
                setSelectedProfileId(event.target.value);
                setPreview(null);
              }}
              style={inputStyle}
            >
              {activeSource.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                  {profile.emailHint ? ` (${profile.emailHint})` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <Stack gap={6}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={selection.cookies} onChange={(e) => setSelection((s) => ({ ...s, cookies: e.target.checked }))} />
            <Text size={12}>{uiText('browser.import.optCookies')}</Text>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={selection.bookmarks} onChange={(e) => setSelection((s) => ({ ...s, bookmarks: e.target.checked }))} />
            <Text size={12}>{uiText('browser.import.optBookmarks')}</Text>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={selection.history} onChange={(e) => setSelection((s) => ({ ...s, history: e.target.checked }))} />
            <Text size={12}>{uiText('browser.import.optHistory')}</Text>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={selection.localStorage} onChange={(e) => setSelection((s) => ({ ...s, localStorage: e.target.checked }))} />
            <Text size={12}>{uiText('browser.import.optLocalStorage')}</Text>
          </label>
        </Stack>

        {activeSource?.keychainPromptExpected && selection.cookies ? (
          <Text size={11} tone="muted">
            {uiText('browser.import.keychainNotice')}
          </Text>
        ) : null}

        <Inline gap={8} wrap>
          <Button variant="ghost" size="sm" disabled={!activeSource?.available || !selectedProfileId || previewLoading} onClick={() => void handlePreview()}>
            <Icon name="Search" size="sm" />
            {previewLoading ? uiText('browser.import.previewLoading') : uiText('browser.import.previewButton')}
          </Button>
          <Button variant="primary" size="sm" disabled={!activeSource?.available || !selectedProfileId || importing} onClick={() => void handleExecuteImport()}>
            <Icon name="Download" size="sm" />
            {importing ? uiText('browser.import.running') : uiText('browser.import.runImport')}
          </Button>
        </Inline>
      </div>

      {preview ? (
        <div style={cardStyle}>
          <Inline gap={8} wrap align="center">
            <Chip>{`${preview.cookieCount} ${uiText('browser.stats.cookies')}`}</Chip>
            <Chip>{`${preview.bookmarkCount} ${uiText('browser.stats.bookmarks')}`}</Chip>
            <Chip>{`${preview.historyCount} ${uiText('browser.stats.history')}`}</Chip>
            <Chip>{`${preview.localStorageOriginCount} ${uiText('browser.stats.localStorageOrigins')}`}</Chip>
          </Inline>

          {preview.domains.length > 0 ? (
            <Stack gap={6}>
              <Inline justify="between" align="center" gap={6}>
                <Text size={11} weight={500}>
                  {uiText('browser.import.domainFilterTitle')}
                </Text>
                {selectedDomains.size > 0 ? (
                  <Button variant="ghost" size="sm" onClick={() => setSelectedDomains(new Set())}>
                    {uiText('browser.import.clearSelection')} ({selectedDomains.size})
                  </Button>
                ) : null}
              </Inline>
              <input
                value={domainSearch}
                onChange={(e) => setDomainSearch(e.target.value)}
                placeholder={uiText('browser.import.domainSearchPlaceholder')}
                style={inputStyle}
              />
              <div style={{ maxHeight: 'min(360px, 45vh)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {filteredDomains.slice(0, 120).map((item) => {
                  const checked = selectedDomains.has(item.domain);
                  return (
                    <label
                      key={item.domain}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, padding: '2px 4px' }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedDomains((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(item.domain);
                              else next.delete(item.domain);
                              return next;
                            });
                          }}
                        />
                        <span style={{ fontFamily: 'var(--lk-ff-mono)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.domain}</span>
                      </span>
                      <Text size={10} tone="muted">
                        {`${item.cookies} ${uiText('browser.stats.cookies')}${item.localStorageKeys > 0 ? ` · ${item.localStorageKeys} LS` : ''}`}
                      </Text>
                    </label>
                  );
                })}
              </div>
            </Stack>
          ) : null}

          {preview.warnings.map((warning) => (
            <Text key={warning} size={11} tone="muted">
              ⚠ {warning}
            </Text>
          ))}
        </div>
      ) : null}

      {result ? (
        <div style={cardStyle} role="status">
          <Inline justify="between" align="center" gap={8}>
            <Inline gap={6} align="center">
              <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)' }} />
              <Text size={12} weight={600}>
                {uiText('browser.import.resultTitle')} ({result.profileName})
              </Text>
            </Inline>
            {onReloadTabs ? (
              <Button variant="ghost" size="sm" onClick={onReloadTabs}>
                <Icon name="Refresh" size="sm" />
                {uiText('browser.import.reloadTabs')}
              </Button>
            ) : null}
          </Inline>
          <Text size={11}>
            {`${uiText('browser.stats.cookies')}: ${result.importedCookies}${result.skippedCookies > 0 ? ` (${result.skippedCookies})` : ''} · ${uiText('browser.stats.bookmarks')}: ${result.importedBookmarks} · ${uiText('browser.stats.history')}: ${result.importedHistory} · ${uiText('browser.stats.localStorageOrigins')}: ${result.importedLocalStorageOrigins}`}
          </Text>
          {result.warnings.map((warning) => (
            <Text key={warning} size={11} tone="muted">
              ⚠ {warning}
            </Text>
          ))}
        </div>
      ) : null}

      <div style={cardStyle}>
        <Text size={12} weight={600}>
          {uiText('browser.import.fileFallbackTitle')}
        </Text>
        <Text size={11} tone="muted">
          {uiText('browser.import.fileFallbackDesc')}
        </Text>
        <Inline gap={8}>
          <Button variant="ghost" size="sm" disabled={importing} onClick={() => void handleFileImport()}>
            <Icon name="FolderImport" size="sm" />
            {uiText('browser.import.pickFile')}
          </Button>
        </Inline>
      </div>
    </Stack>
  );
}
