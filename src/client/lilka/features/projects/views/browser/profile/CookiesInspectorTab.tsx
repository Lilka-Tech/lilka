import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { WorkBrowserCookieRecord } from '../workBrowserProfile.types';

const JWT_HINT_REGEX = /^[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}$/;

const cardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 10,
  background: 'var(--lk-panel, var(--lk-bg-2))',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

export function CookiesInspectorTab({ projectId, onMutated }: { projectId: string; onMutated?: () => void }) {
  const api = window.electronAPI?.workBrowserProfile;
  const [cookies, setCookies] = useState<WorkBrowserCookieRecord[]>([]);
  const [query, setQuery] = useState('');
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [newName, setNewName] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newHttpOnly, setNewHttpOnly] = useState(false);
  const [newSecure, setNewSecure] = useState(true);

  const load = useCallback(async () => {
    if (!api) return;
    const list = await api.listCookies(projectId, { query: query.trim() || undefined });
    setCookies(list);
  }, [api, projectId, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const map = new Map<string, WorkBrowserCookieRecord[]>();
    for (const cookie of cookies) {
      const domain = cookie.domain || '(unknown)';
      const bucket = map.get(domain) ?? [];
      bucket.push(cookie);
      map.set(domain, bucket);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [cookies]);

  const handleAddCookie = async () => {
    if (!api || !newDomain.trim() || !newName.trim()) return;
    await api.setCookie(projectId, {
      domain: newDomain.trim(),
      name: newName.trim(),
      value: newValue,
      path: '/',
      secure: newSecure,
      httpOnly: newHttpOnly,
      sameSite: 'lax',
    });
    setNewDomain('');
    setNewName('');
    setNewValue('');
    setAdding(false);
    await load();
    onMutated?.();
  };

  const handleDeleteCookie = async (cookie: WorkBrowserCookieRecord) => {
    if (!api) return;
    await api.deleteCookies(projectId, { domain: cookie.domain, name: cookie.name, path: cookie.path, secure: cookie.secure });
    await load();
    onMutated?.();
  };

  const handleDeleteDomain = async (domain: string) => {
    if (!api) return;
    await api.deleteCookies(projectId, { domain });
    await load();
    onMutated?.();
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(cookies, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lilka-cookies-${projectId.slice(0, 8)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Stack gap={10}>
      <Inline gap={6} align="center" wrap>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={uiText('browser.cookies.searchPlaceholder')}
          style={{ ...inputStyle, flex: 1, minWidth: 180 }}
        />
        <Button variant="ghost" size="sm" onClick={() => setAdding((v) => !v)}>
          <Icon name="Plus" size="sm" />
          {uiText('browser.cookies.addButton')}
        </Button>
        <Button variant="ghost" size="sm" disabled={cookies.length === 0} onClick={handleExportJson}>
          <Icon name="Download" size="sm" />
          {uiText('browser.cookies.exportJson')}
        </Button>
      </Inline>

      {adding ? (
        <div style={cardStyle}>
          <Text size={11} weight={600}>
            {uiText('browser.cookies.addTitle')}
          </Text>
          <Inline gap={6} wrap>
            <input
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder={uiText('browser.cookies.domainPlaceholder')}
              style={{ ...inputStyle, flex: 1, fontFamily: 'var(--lk-ff-mono)' }}
            />
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={uiText('browser.cookies.namePlaceholder')}
              style={{ ...inputStyle, flex: 1, fontFamily: 'var(--lk-ff-mono)' }}
            />
          </Inline>
          <input
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder={uiText('browser.cookies.valuePlaceholder')}
            style={{ ...inputStyle, fontFamily: 'var(--lk-ff-mono)' }}
          />
          <Inline justify="between" align="center" wrap gap={8}>
            <Inline gap={12}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                <input type="checkbox" checked={newSecure} onChange={(e) => setNewSecure(e.target.checked)} />
                {uiText('browser.cookies.flagSecure')}
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                <input type="checkbox" checked={newHttpOnly} onChange={(e) => setNewHttpOnly(e.target.checked)} />
                {uiText('browser.cookies.flagHttpOnly')}
              </label>
            </Inline>
            <Button variant="primary" size="sm" onClick={() => void handleAddCookie()}>
              {uiText('browser.profile.save')}
            </Button>
          </Inline>
        </div>
      ) : null}

      {grouped.length === 0 ? (
        <Text size={12} tone="muted" style={{ padding: 12 }}>
          {uiText('browser.cookies.empty')}
        </Text>
      ) : (
        <Stack gap={8} data-cookies-list="true">
          {grouped.map(([domain, domainCookies]) => (
            <div key={domain} style={cardStyle}>
              <Inline justify="between" align="center" gap={8}>
                <Text size={12} weight={600} style={{ fontFamily: 'var(--lk-ff-mono)' }}>
                  {domain} ({domainCookies.length})
                </Text>
                <Button variant="ghost" size="sm" onClick={() => void handleDeleteDomain(domain)}>
                  <Icon name="Trash" size="sm" />
                  {uiText('browser.cookies.deleteDomain')}
                </Button>
              </Inline>
              {domainCookies.map((cookie) => {
                const key = `${cookie.domain}|${cookie.path}|${cookie.name}`;
                const revealed = revealedKeys.has(key);
                const looksJwt = JWT_HINT_REGEX.test(cookie.value.trim());
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '4px 6px',
                      borderRadius: 5,
                      background: 'var(--lk-bg)',
                      fontSize: 11,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Inline gap={6} align="center" wrap>
                        <span style={{ fontFamily: 'var(--lk-ff-mono)', fontWeight: 600 }}>{cookie.name}</span>
                        {cookie.httpOnly ? <Chip>{uiText('browser.cookies.flagHttpOnly')}</Chip> : null}
                        {cookie.secure ? <Chip>{uiText('browser.cookies.flagSecure')}</Chip> : null}
                        {looksJwt ? <Chip tone="accent">{uiText('browser.cookies.flagJwt')}</Chip> : null}
                      </Inline>
                      <div
                        style={{
                          fontFamily: 'var(--lk-ff-mono)',
                          color: 'var(--lk-fg-3)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          marginTop: 2,
                        }}
                      >
                        {revealed ? cookie.value : `${cookie.value.slice(0, 8)}••••••••`}
                      </div>
                    </div>
                    <Inline gap={4}>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={revealed ? uiText('browser.cookies.hideValue') : uiText('browser.cookies.revealValue')}
                        onClick={() =>
                          setRevealedKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          })
                        }
                      >
                        <Icon name={revealed ? 'EyeOff' : 'Eye'} size="sm" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={uiText('browser.cookies.copyValue')}
                        onClick={() => void navigator.clipboard?.writeText?.(cookie.value)}
                      >
                        <Icon name="Copy" size="sm" />
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`Delete ${cookie.name}`} onClick={() => void handleDeleteCookie(cookie)}>
                        <Icon name="Trash" size="sm" />
                      </Button>
                    </Inline>
                  </div>
                );
              })}
            </div>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
