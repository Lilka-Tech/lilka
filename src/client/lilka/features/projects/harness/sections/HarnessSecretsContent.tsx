import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { EditorialBadge, EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { RemoteSessionControls } from '@/client/lilka/features/account/RemoteSessionControls';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ManagedProjectSecretsPanel } from './ManagedProjectSecretsPanel';

/** Project-scoped secrets managed directly in `.agents/.env`, plus optional Lilka Cloud team secrets. */
export function HarnessSecretsContent() {
  const auth = useAuth();
  const project = useOptionalActiveProject();
  const principal = auth.user && 'sub' in auth.user ? auth.user.sub : (auth.user?.email ?? 'offline');
  return <ScopedHarnessSecrets key={`${principal}:${auth.remoteTenantId ?? ''}:${project?.projectId ?? ''}`} />;
}

function ScopedHarnessSecrets() {
  const { canShareSecrets: canShare, canManageSecrets } = useSubscription();
  const { isAuthenticated, isMockAuth } = useAuth();
  const cloudVaultReady = isAuthenticated && !isMockAuth;
  const localProjectId = useOptionalActiveProject()?.projectId ?? null;
  const remoteProjectId = useOptionalActiveProject()?.remoteId ?? null;
  const utils = trpc.useUtils();

  const envInfo = trpc.localSecretRouter.getProjectEnvInfo?.useQuery?.({ projectId: localProjectId ?? '' }, { enabled: Boolean(localProjectId) });
  const projectSecrets = trpc.localSecretRouter.listUserProjectSecrets.useQuery({ projectId: localProjectId ?? '' }, { enabled: Boolean(localProjectId) });

  const upsertProject = trpc.localSecretRouter.upsertUserProjectSecret.useMutation({
    onSuccess: () => {
      void utils.localSecretRouter.listUserProjectSecrets.invalidate();
      void utils.localSecretRouter?.getProjectEnvInfo?.invalidate?.();
    },
  });
  const revokeProject = trpc.localSecretRouter.revokeUserProjectSecret.useMutation({
    onSuccess: () => {
      void utils.localSecretRouter.listUserProjectSecrets.invalidate();
      void utils.localSecretRouter?.getProjectEnvInfo?.invalidate?.();
    },
  });
  const revealProject = trpc.localSecretRouter.revealUserProjectSecret.useMutation();

  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const subscriptionPath = `/projects/${localProjectId}/harness/settings/subscription`;

  const toggleReveal = async (secretId: string) => {
    if (!localProjectId) return;
    if (revealed[secretId]) {
      setRevealed((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== secretId)));
      return;
    }
    const result = await revealProject.mutateAsync({ projectId: localProjectId, secretId });
    setRevealed((current) => ({ ...current, [secretId]: result.value }));
  };

  const copySecret = async (secretId: string) => {
    if (!localProjectId) return;
    let secretValue = revealed[secretId];
    if (!secretValue) {
      const result = await revealProject.mutateAsync({ projectId: localProjectId, secretId });
      secretValue = result.value;
    }
    await navigator.clipboard?.writeText(secretValue);
    setCopiedId(secretId);
    setTimeout(() => setCopiedId((cur) => (cur === secretId ? null : cur)), 1600);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!localProjectId || !value) return;
    const trimmedName = name.trim();
    if (!trimmedName) return;
    void upsertProject.mutateAsync({ projectId: localProjectId, name: trimmedName, value }).then(() => {
      setName('');
      setValue('');
    });
  };

  const loading = Boolean(localProjectId) && projectSecrets.isLoading;
  const queryError = projectSecrets.error;
  const existingNames = new Set((projectSecrets.data ?? []).map((item) => item.name));
  const isUpdating = Boolean(name.trim() && existingNames.has(name.trim()));

  if (!localProjectId) {
    return (
      <InlineStatus compact tone="info">
        {uiText('secrets.local.project.scope.needs.active.project.c9e2a1')}
      </InlineStatus>
    );
  }

  return (
    <div className={editorialStyles.stack}>
      {cloudVaultReady ? <RemoteSessionControls /> : null}

      <EditorialPanel
        eyebrow="DotAgents · .env"
        title={`${uiText('secrets.harness.scope.project.secrets.b2e8f1')} (.env)`}
        description={
          <>
            {uiText('harness.secrets.help.lead')} <code>{uiText('paths.dotAgentsEnv')}</code> {uiText('harness.secrets.help.permission')} <code>0600</code>
            {uiText('harness.secrets.help.outsideSqlite')} <code>{'${NOME_DA_VARIAVEL}'}</code> {uiText('harness.secrets.help.usage')}
          </>
        }
        badge={
          <EditorialBadge mono tone="accent">
            {uiText('harness.secrets.count', { count: projectSecrets.data?.length ?? 0 })}
          </EditorialBadge>
        }
      >
        {envInfo?.data?.envPath ? (
          <div
            className={editorialStyles.scopePath}
            style={{ padding: '7px 10px', borderRadius: 'var(--lk-r-sm)', background: 'var(--lk-bg)', border: '1px solid var(--lk-border-soft)' }}
          >
            {envInfo.data.envPath}
          </div>
        ) : null}

        {envInfo?.data?.missingKeys && envInfo.data.missingKeys.length > 0 ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <InlineStatus compact tone="info">
              {uiText('harness.secrets.missing.prefix')} <code>{uiText('paths.envExample')}</code> {uiText('harness.secrets.missing.suffix')}{' '}
              <code>{uiText('paths.env')}</code> {uiText('harness.secrets.missing.hint')}
            </InlineStatus>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {envInfo.data.missingKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setName(key)}
                  style={{
                    fontSize: 11,
                    fontFamily: 'var(--lk-font-mono)',
                    padding: '3px 9px',
                    borderRadius: 999,
                    border: '1px solid color-mix(in srgb, var(--lk-warn) 45%, var(--lk-border))',
                    background: 'var(--lk-warn-bg)',
                    color: 'var(--lk-warn)',
                    cursor: 'pointer',
                    fontWeight: 600,
                  }}
                >
                  + {key}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <form onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <FormField
              label={uiText('secrets.name')}
              aria-label={uiText('secrets.projectPersonal.name')}
              value={name}
              placeholder={uiText('secrets.name.placeholder')}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <FormField
              label={uiText('secrets.value')}
              aria-label={uiText('secrets.projectPersonal.value')}
              type="password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" size="sm" style={{ height: 34 }} disabled={upsertProject.isPending || !name.trim() || !value}>
            {isUpdating ? 'Atualizar' : uiText('secrets.create')}
          </Button>
        </form>

        {upsertProject.error ? <InlineStatus tone="error">{upsertProject.error.message}</InlineStatus> : null}
      </EditorialPanel>

      {loading ? (
        <InlineStatus compact>{uiText('secrets.harness.loading.b8e330')}</InlineStatus>
      ) : queryError ? (
        <InlineStatus compact tone="error">
          {queryError.message}
        </InlineStatus>
      ) : (
        <>
          <EditorialPanel eyebrow="Variáveis Armazenadas" title={uiText('harness.secrets.activeTitle')} flush>
            {projectSecrets.data?.length === 0 ? (
              <div style={{ padding: 16 }}>
                <InlineStatus compact>{uiText('secrets.harness.empty.scope.a1d6e9')}</InlineStatus>
              </div>
            ) : (
              <ul className={editorialStyles.rowList} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {(projectSecrets.data ?? []).map((secret) => (
                  <li key={secret.id} className={editorialStyles.rowItem} style={{ flexWrap: 'wrap' }}>
                    <div className={editorialStyles.rowItemText} style={{ flex: '1 1 220px' }}>
                      <code className={editorialStyles.mono} style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)', overflowWrap: 'anywhere' }}>
                        {secret.name}
                      </code>
                      <code className={editorialStyles.rowItemMono} style={{ overflowWrap: 'anywhere' }}>
                        {revealed[secret.id] ?? uiText('secrets.masked')}
                      </code>
                    </div>
                    <div className={editorialStyles.inlineActions}>
                      <Button type="button" size="sm" variant="ghost" onClick={() => void toggleReveal(secret.id)}>
                        {revealed[secret.id] ? <Icon name="EyeOff" style={{ width: 13, height: 13 }} /> : <Icon name="Eye" style={{ width: 13, height: 13 }} />}
                        {revealed[secret.id] ? uiText('secrets.hide') : uiText('secrets.reveal')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => void copySecret(secret.id)} title={uiText('harness.secrets.copyValue')}>
                        <Icon name="Copy" style={{ width: 13, height: 13 }} /> {copiedId === secret.id ? 'Copiado' : 'Copiar'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setName(secret.name);
                          setValue('');
                        }}
                      >
                        <Icon name="Pencil" style={{ width: 13, height: 13 }} /> {uiText('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={revokeProject.isPending}
                        onClick={() => revokeProject.mutate({ projectId: localProjectId, secretId: secret.id })}
                      >
                        <Icon name="Trash" style={{ width: 13, height: 13 }} /> {uiText('secrets.revoke')}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </EditorialPanel>

          {cloudVaultReady && remoteProjectId ? (
            <ManagedProjectSecretsPanel remoteProjectId={remoteProjectId} />
          ) : (
            <InlineStatus compact tone="info">
              {uiText('secrets.harness.team.scope.needs.cloud.link.e5c8b3')}
            </InlineStatus>
          )}
        </>
      )}

      {!canManageSecrets ? (
        <InlineStatus compact tone="info">
          {uiText('subscription.w12.managed.requires.pro')}
        </InlineStatus>
      ) : null}
      {!canShare ? (
        <p style={{ margin: 0, width: '100%', fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>
          {uiText('secrets.harness.sharing.needs.cloud.plan.f2b8d4')}{' '}
          <Link to={subscriptionPath} style={{ color: 'var(--lk-accent)', textDecoration: 'underline' }}>
            {uiText('secrets.harness.open.subscription.c3a9f7')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
