import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

/**
 * Settings tab to manage the Computer Use per-app always-allow list. Backed by
 * the same policy the agent uses, so what the user sees here is exactly what the
 * agent is permitted to operate. Terminals and Lilka itself are permanently
 * blocked server-side and can't be added.
 */
export function ComputerUseTab() {
  const utils = trpc.useUtils();
  const system = trpc.appPermissionRouter.systemPermissions.useQuery(undefined, { refetchOnWindowFocus: true });
  const permissions = trpc.appPermissionRouter.listAppPermissions.useQuery();
  const allow = trpc.appPermissionRouter.alwaysAllowApp.useMutation({
    onSuccess: () => utils.appPermissionRouter.listAppPermissions.invalidate(),
  });
  const revoke = trpc.appPermissionRouter.revokeApp.useMutation({
    onSuccess: () => utils.appPermissionRouter.listAppPermissions.invalidate(),
  });

  const [appName, setAppName] = useState('');
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const alwaysAllowed = permissions.data?.alwaysAllowed ?? [];
  const trimmed = appName.trim();
  const canAdd = trimmed.length > 0 && !allow.isPending;

  const addApp = async () => {
    setBlockedNotice(null);
    try {
      const result = await allow.mutateAsync({ appName: trimmed });
      if (!result.granted) {
        setBlockedNotice(uiText('console.cannot.be.allowed.terminals.and.lilka.itself.are.232e64', { value0: trimmed }));
        return;
      }
      setAppName('');
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section aria-label={uiText('device.permissions.title')}>
        <strong>{uiText('device.permissions.title')}</strong>
        <p>{uiText('device.permissions.help')}</p>
        {system.data ? (
          <dl>
            {Object.entries(system.data.capabilities).map(([key, state]) => (
              <div key={key}>
                <dt>{uiText(key === 'accessibility' ? 'device.permissions.accessibility' : 'device.permissions.screen')}</dt>
                <dd>{uiText(`device.permissions.${state}`)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <InlineStatus compact>{uiText('device.permissions.unknown')}</InlineStatus>
        )}
        <Button variant="ghost" size="sm" onClick={() => void system.refetch()} disabled={system.isFetching}>
          {uiText('device.permissions.refresh')}
        </Button>
      </section>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{uiText('components.allowed.apps.30baa2')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          {uiText('console.control.which.apps.the.agent.can.operate.through.computer.8e77ff')}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {permissions.isLoading ? <InlineStatus compact>{uiText('console.loading.allowed.apps.ede3c6')}</InlineStatus> : null}
        {permissions.isError ? (
          <EmptyState
            icon="Flag"
            title={uiText('console.could.not.load.permissions.fb9f8a')}
            description={permissions.error?.message ?? uiText('components.refresh.console.and.try.again.79ac9c')}
            tone="error"
            density="inline"
            role="alert"
          />
        ) : null}

        {!permissions.isLoading && !permissions.isError && alwaysAllowed.length === 0 ? (
          <EmptyState
            icon="Lock"
            title={uiText('console.no.always.allowed.apps.689b4c')}
            description={uiText('console.add.an.app.below.so.the.agent.can.operate.44da4a')}
            density="inline"
          />
        ) : null}

        {alwaysAllowed.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {alwaysAllowed.map((app) => (
              <div
                key={app}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  background: 'var(--lk-bg-2)',
                  border: '1px solid var(--lk-border)',
                  borderRadius: 'var(--lk-r-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Icon name="Tool" size="sm" />
                  <span style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{app}</span>
                  <Chip tone="ok">{uiText('components.always.allowed.d2c674')}</Chip>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={uiText('console.revoke.permission.for.ad438a', { value0: app })}
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate({ appName: app })}
                >
                  <Icon name="Trash" size="sm" />
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        {revoke.isError ? <InlineStatus tone="error">{revoke.error?.message ?? uiText('console.could.not.revoke.app.access.859d81')}</InlineStatus> : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 200 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('console.app.name.7f5082')}</span>
            <input
              aria-label={uiText('console.name.of.the.app.to.allow.1670ac')}
              placeholder="Safari, Calculator, Notepad..."
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canAdd) void addApp();
              }}
              style={{ ...inputStyle, width: '100%', minWidth: 0 }}
            />
          </div>
          <Button variant="primary" size="sm" disabled={!canAdd} onClick={() => void addApp()} leftIcon={<Icon name="Plus" size="sm" />}>
            {allow.isPending ? uiText('components.adding.6b6ddf') : uiText('components.always.allow.12eea6')}
          </Button>
        </div>
        {blockedNotice ? <InlineStatus tone="error">{blockedNotice}</InlineStatus> : null}
        {allow.isError ? <InlineStatus tone="error">{allow.error?.message ?? uiText('console.could.not.add.the.app.96f971')}</InlineStatus> : null}
      </div>
    </div>
  );
}
