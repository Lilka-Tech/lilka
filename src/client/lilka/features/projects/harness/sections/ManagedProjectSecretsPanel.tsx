import { hashKey } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Grid, Inline } from '@/client/lilka/components/ui/layout';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { useProjectMembership } from '@/client/lilka/features/projects/hooks/useProjectMembership';
import { t } from '@/client/lilka/i18n';
import { apiTrpc } from '@/client/lilka/service';

/** Remote values travel only through the authenticated API, never through agent/tool arguments. */
export function ManagedProjectSecretsPanel({ remoteProjectId }: { remoteProjectId: string }) {
  const auth = useAuth();
  const principal = auth.user && 'sub' in auth.user ? auth.user.sub : (auth.user?.email ?? 'offline');
  return (
    <ScopedManagedSecrets
      key={`${principal}:${auth.remoteTenantId ?? ''}:${remoteProjectId}`}
      remoteProjectId={remoteProjectId}
      principal={principal}
      tenantId={auth.remoteTenantId ?? ''}
    />
  );
}
function ScopedManagedSecrets({ remoteProjectId, principal, tenantId }: { remoteProjectId: string; principal: string; tenantId: string }) {
  const subscription = useSubscription();
  const membership = useProjectMembership(remoteProjectId);
  const [scope, setScope] = useState<'project' | 'user_project' | 'user' | 'shared'>('project');
  const canWrite = subscription.canManageSecrets && scope !== 'shared' && (scope !== 'project' || membership.isAdmin);
  const canShare = subscription.canShareSecrets && scope === 'user';
  const options = { queryKeyHashFn: (key: readonly unknown[]) => hashKey(['managed-secrets', principal, tenantId, key]), gcTime: 0, staleTime: 0 };
  const query = apiTrpc.projectSecretRouter.listProjectSecrets.useQuery({ projectId: remoteProjectId }, { ...options, enabled: scope === 'project' });
  const personalProjectQuery = apiTrpc.projectSecretRouter.listUserProjectSecrets.useQuery(
    { projectId: remoteProjectId },
    { ...options, enabled: scope === 'user_project' },
  );
  const createPersonalProject = apiTrpc.projectSecretRouter.createUserProjectSecret.useMutation();
  const revealPersonalProject = apiTrpc.projectSecretRouter.revealUserProjectSecret.useMutation();
  const revokePersonalProject = apiTrpc.projectSecretRouter.revokeUserProjectSecret.useMutation();
  const personalQuery = apiTrpc.projectSecretRouter.listUserSecrets.useQuery(undefined, { ...options, enabled: scope === 'user' });
  const sharedQuery = apiTrpc.projectSecretRouter.listSecretsSharedWithMe.useQuery(undefined, { ...options, enabled: scope === 'shared' });
  const visible = scope === 'shared' ? sharedQuery : scope === 'user' ? personalQuery : scope === 'user_project' ? personalProjectQuery : query;
  const records: Array<{ id: string; name: string; status?: string; version?: number }> = visible.error
    ? []
    : scope === 'shared'
      ? (sharedQuery.data ?? []).map((entry) => ({ id: entry.secretId, name: entry.secretId }))
      : scope === 'user'
        ? (personalQuery.data ?? [])
        : scope === 'user_project'
          ? (personalProjectQuery.data ?? [])
          : (query.data ?? []);
  const revealShared = apiTrpc.projectSecretRouter.revealSharedSecret.useMutation();
  const createPersonal = apiTrpc.projectSecretRouter.createUserSecret.useMutation();
  const revealPersonal = apiTrpc.projectSecretRouter.revealUserSecret.useMutation();
  const revokePersonal = apiTrpc.projectSecretRouter.revokeUserSecret.useMutation();
  const create = apiTrpc.projectSecretRouter.createProjectSecret.useMutation();
  const reveal = apiTrpc.projectSecretRouter.revealProjectSecret.useMutation();
  const revoke = apiTrpc.projectSecretRouter.revokeProjectSecret.useMutation();
  const share = apiTrpc.projectSecretRouter.shareSecret.useMutation();
  const unshare = apiTrpc.projectSecretRouter.unshareSecret.useMutation();
  const [selectedId, setSelectedId] = useState('');
  const shares = apiTrpc.projectSecretRouter.listSecretShares.useQuery({ secretId: selectedId }, { ...options, enabled: !!selectedId });
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [grantee, setGrantee] = useState('');
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [confirmRevoke, setConfirmRevoke] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const execute = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await visible.refetch();
      if (selectedId) await shares.refetch();
    } catch (reason) {
      setRevealed({});
      setError(reason instanceof Error ? reason.message : t('remote.admin.failed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Grid
      className="lk-managed-secrets"
      aria-label={t('remote.secrets.title')}
      as="section"
      columns={1}
      gap={12}
      style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, overflowWrap: 'anywhere' }}
    >
      <style>{`
        .lk-managed-secrets form { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; min-width: 0; }
        .lk-managed-secrets label { display: grid; gap: 6px; min-width: 0; }
        .lk-managed-secrets form label { flex: 1 1 200px; }
        .lk-managed-secrets input, .lk-managed-secrets select { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; min-height: 36px; padding: 0 10px; border: 1px solid var(--lk-border); border-radius: var(--lk-r-sm); background: var(--lk-bg-2); color: var(--lk-fg); }
        .lk-managed-secrets article { min-width: 0; grid-template-columns: minmax(0, 1fr); }
        .lk-managed-secrets code { overflow-wrap: anywhere; word-break: break-word; min-width: 0; }
        .lk-managed-secrets button { max-width: 100%; white-space: normal; }
      `}</style>
      <h3>{t('remote.secrets.title')}</h3>
      <p>{t('remote.secrets.description')}</p>
      <p>{t('remote.secrets.manager')}</p>
      <label>
        {t('remote.secrets.scope')}
        <select
          value={scope}
          onChange={(event) => {
            setScope(event.target.value as 'project' | 'user_project' | 'user' | 'shared');
            setRevealed({});
            setSelectedId('');
            setConfirmRevoke('');
            setValue('');
            setName('');
            setGrantee('');
            setError('');
          }}
        >
          <option value="project">{t('remote.secrets.project')}</option>
          <option value="user_project">{t('remote.secrets.personalProject')}</option>
          <option value="user">{t('remote.secrets.personal')}</option>
          <option value="shared">{t('remote.secrets.received')}</option>
        </select>
      </label>
      {!subscription.canManageSecrets ? <p>{t('subscription.w12.managed.requires.pro')}</p> : null}
      {error || visible.error || shares.error ? (
        <div role="alert">
          {error || visible.error?.message || shares.error?.message}
          <Button
            onClick={() => {
              void visible.refetch();
              if (selectedId) void shares.refetch();
            }}
          >
            {t('history.controls.retry')}
          </Button>
        </div>
      ) : null}
      {visible.isLoading ? <p role="status">{t('components.loading.bca482')}</p> : null}
      {scope !== 'shared' ? (
        <Inline
          onSubmit={(event) => {
            event.preventDefault();
            if (!canWrite || busy || !name.trim() || !value) return;
            void execute(async () => {
              if (scope === 'user') await createPersonal.mutateAsync({ name: name.trim(), value });
              else if (scope === 'user_project') await createPersonalProject.mutateAsync({ projectId: remoteProjectId, name: name.trim(), value });
              else await create.mutateAsync({ projectId: remoteProjectId, name: name.trim(), value });
              setValue('');
              setName('');
            });
          }}
          as="form"
          gap={8}
          align="stretch"
          wrap
        >
          <label>
            {t('secrets.name')}
            <input aria-label={t('remote.secrets.name')} value={name} maxLength={128} onChange={(event) => setName(event.target.value)} autoComplete="off" />
          </label>
          <label>
            {t('secrets.value')}
            <input
              aria-label={t('remote.secrets.value')}
              type="password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoComplete="new-password"
            />
          </label>
          <Button type="submit" disabled={!canWrite || busy || !name.trim() || !value}>
            {t('remote.secrets.create')}
          </Button>
        </Inline>
      ) : null}
      {records.map((secret) => (
        <article key={secret.id} style={{ border: '1px solid var(--lk-border)', padding: 12, borderRadius: 8, display: 'grid', gap: 8 }}>
          <strong>{secret.name}</strong>
          <small>
            {secret.status ?? t('remote.secrets.received')}
            {secret.version ? ` · v${secret.version}` : ''}
          </small>
          <code style={{ whiteSpace: 'pre-wrap' }}>{revealed[secret.id] ?? t('secrets.masked')}</code>
          <Inline gap={8} align="stretch" wrap>
            <Button
              disabled={busy || (secret.status !== undefined && secret.status !== 'active')}
              onClick={() => {
                if (revealed[secret.id]) {
                  setRevealed(Object.fromEntries(Object.entries(revealed).filter(([id]) => id !== secret.id)));
                  return;
                }
                void execute(async () => {
                  const result =
                    scope === 'shared'
                      ? await revealShared.mutateAsync({ secretId: secret.id })
                      : scope === 'user'
                        ? await revealPersonal.mutateAsync({ secretId: secret.id })
                        : scope === 'user_project'
                          ? await revealPersonalProject.mutateAsync({ projectId: remoteProjectId, secretId: secret.id })
                          : await reveal.mutateAsync({ projectId: remoteProjectId, secretId: secret.id });
                  setRevealed((current) => ({ ...current, [secret.id]: result.value }));
                });
              }}
            >
              {revealed[secret.id] ? t('secrets.hide') : t('secrets.reveal')}
            </Button>
            {scope === 'user' ? (
              <Button disabled={busy} onClick={() => setSelectedId(selectedId === secret.id ? '' : secret.id)}>
                {t('remote.secrets.shares')}
              </Button>
            ) : null}
            <Button disabled={!canWrite || busy || (secret.status !== undefined && secret.status !== 'active')} onClick={() => setConfirmRevoke(secret.id)}>
              {t('secrets.revoke')}
            </Button>
          </Inline>
          {confirmRevoke === secret.id ? (
            <fieldset style={{ minWidth: 0, padding: 12, border: '1px solid var(--lk-border)', borderRadius: 8 }}>
              <legend>{t('remote.secrets.confirmRevoke')}</legend>
              <Button
                disabled={!canWrite || busy}
                onClick={() =>
                  void execute(async () => {
                    if (scope === 'user') await revokePersonal.mutateAsync({ secretId: secret.id });
                    else if (scope === 'user_project') await revokePersonalProject.mutateAsync({ projectId: remoteProjectId, secretId: secret.id });
                    else await revoke.mutateAsync({ projectId: remoteProjectId, secretId: secret.id });
                    setRevealed({});
                    setConfirmRevoke('');
                  })
                }
              >
                {t('remote.secrets.confirm')}
              </Button>
              <Button onClick={() => setConfirmRevoke('')}>{t('remote.secrets.cancel')}</Button>
            </fieldset>
          ) : null}
          {selectedId === secret.id ? (
            <Grid gap={8}>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!canShare || busy || !grantee.trim()) return;
                  void execute(async () => {
                    await share.mutateAsync({ secretId: secret.id, granteeUserId: grantee.trim() });
                    setGrantee('');
                  });
                }}
              >
                <label>
                  {t('remote.secrets.grantee')}
                  <input value={grantee} onChange={(event) => setGrantee(event.target.value)} />
                </label>
                <Button type="submit" disabled={!canShare || busy || !grantee.trim()}>
                  {t('remote.secrets.share')}
                </Button>
              </form>
              {(shares.data ?? []).map((entry) => (
                <div key={entry.id}>
                  {entry.granteeUserId}
                  <Button
                    disabled={!canShare || busy}
                    onClick={() => void execute(() => unshare.mutateAsync({ secretId: secret.id, granteeUserId: entry.granteeUserId }))}
                  >
                    {t('remote.secrets.unshare')}
                  </Button>
                </div>
              ))}
            </Grid>
          ) : null}
        </article>
      ))}
      {!visible.isLoading && records.length === 0 ? <p>{t('secrets.harness.empty.scope.a1d6e9')}</p> : null}
    </Grid>
  );
}
