import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';

/**
 * Settings tab to manage the Computer Use per-app always-allow list. Backed by
 * the same policy the agent uses, so what the user sees here is exactly what the
 * agent is permitted to operate. Terminals and Lilka itself are permanently
 * blocked server-side and can't be added.
 */
export function ComputerUseTab() {
  const utils = trpc.useUtils();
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
        setBlockedNotice(`"${trimmed}" não pode ser permitido: terminais e o próprio Lilka são bloqueados por segurança.`);
        return;
      }
      setAppName('');
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Apps permitidos</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          Controle quais aplicativos o agente pode operar via Computer Use. Terminais e o próprio Lilka são sempre bloqueados. No macOS, conceda também Screen
          Recording e Accessibility em Ajustes do Sistema.
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {permissions.isLoading ? <InlineStatus compact>Carregando apps permitidos.</InlineStatus> : null}
        {permissions.isError ? (
          <EmptyState
            icon="Flag"
            title="Não foi possível carregar as permissões"
            description={permissions.error?.message ?? 'Atualize a Console e tente novamente.'}
            tone="error"
            density="inline"
            role="alert"
          />
        ) : null}

        {!permissions.isLoading && !permissions.isError && alwaysAllowed.length === 0 ? (
          <EmptyState
            icon="Lock"
            title="Nenhum app sempre-permitido"
            description="Adicione um app abaixo para que o agente possa operá-lo sem pedir permissão a cada vez."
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
                  <Chip tone="ok">sempre permitido</Chip>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={`Revogar permissão de ${app}`}
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate({ appName: app })}
                >
                  <Icon name="Trash" size="sm" />
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        {revoke.isError ? <InlineStatus tone="error">{revoke.error?.message ?? 'Não foi possível revogar o app.'}</InlineStatus> : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 200 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>Nome do app</span>
            <input
              aria-label="Nome do app para permitir"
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
            {allow.isPending ? 'Adicionando' : 'Sempre permitir'}
          </Button>
        </div>
        {blockedNotice ? <InlineStatus tone="error">{blockedNotice}</InlineStatus> : null}
        {allow.isError ? <InlineStatus tone="error">{allow.error?.message ?? 'Não foi possível adicionar o app.'}</InlineStatus> : null}
      </div>
    </div>
  );
}
