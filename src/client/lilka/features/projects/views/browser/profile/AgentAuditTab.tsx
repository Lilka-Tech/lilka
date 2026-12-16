import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { WorkBrowserAuditEntry } from '../workBrowserProfile.types';

export function AgentAuditTab({ projectId }: { projectId: string }) {
  const api = window.electronAPI?.workBrowserProfile;
  const [entries, setEntries] = useState<WorkBrowserAuditEntry[]>([]);

  const load = useCallback(async () => {
    if (!api) return;
    setEntries(await api.listAudit(projectId, 150));
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return window.electronAPI?.onWorkBrowserAgentActivity?.((payload) => {
      if (payload.projectId === projectId) void load();
    });
  }, [load, projectId]);

  const handleClear = async () => {
    if (!api) return;
    await api.clearAudit(projectId);
    setEntries([]);
  };

  return (
    <Stack gap={10}>
      <Inline justify="between" align="center" gap={8} wrap>
        <Text size={11} tone="muted" style={{ flex: 1 }}>
          {uiText('browser.audit.subtitle')}
        </Text>
        <Inline gap={6}>
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <Icon name="Refresh" size="sm" />
            {uiText('browser.audit.refresh')}
          </Button>
          <Button variant="ghost" size="sm" disabled={entries.length === 0} onClick={() => void handleClear()}>
            <Icon name="Trash" size="sm" />
            {uiText('browser.audit.clear')}
          </Button>
        </Inline>
      </Inline>

      {entries.length === 0 ? (
        <Text size={12} tone="muted" style={{ padding: 12 }}>
          {uiText('browser.audit.empty')}
        </Text>
      ) : (
        <Stack gap={6} data-audit-list="true">
          {entries.map((entry) => (
            <div
              key={entry.id}
              style={{
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                padding: '7px 10px',
                background: 'var(--lk-panel, var(--lk-bg-2))',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <Inline justify="between" align="center" gap={6} wrap>
                <Inline gap={6} align="center" wrap>
                  <Chip tone={entry.ok ? 'ok' : 'err'}>{entry.ok ? 'OK' : entry.code || 'ERR'}</Chip>
                  <Chip>{entry.category}</Chip>
                  <Text size={11} weight={600} style={{ fontFamily: 'var(--lk-ff-mono)' }}>
                    {entry.command}
                  </Text>
                  {entry.domain ? (
                    <Text size={11} tone="muted" style={{ fontFamily: 'var(--lk-ff-mono)' }}>
                      {entry.domain}
                    </Text>
                  ) : null}
                </Inline>
                <Text size={10} tone="muted">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </Text>
              </Inline>
              <Text size={11} tone="muted">
                {entry.summary}
              </Text>
            </div>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
