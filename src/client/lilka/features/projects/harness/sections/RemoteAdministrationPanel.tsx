import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { RemoteSessionControls } from '@/client/lilka/features/account/RemoteSessionControls';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { t } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { Grid } from '@/client/lilka/components/ui/layout';

type Metadata = Record<string, unknown>;
function rows(value: unknown): Metadata[] {
  return Array.isArray(value) ? (value.filter((row) => row && typeof row === 'object') as Metadata[]) : [];
}
function objectJson(text: string): Record<string, unknown> {
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('remote.admin.objectRequired'));
  return value;
}
export function RemoteAdministrationPanel({ projectId, remoteProjectId }: { projectId: string; remoteProjectId: string | null }) {
  const [open, setOpen] = useState(false);
  const auth = useAuth();
  const principal = auth.user && 'sub' in auth.user ? auth.user.sub : (auth.user?.email ?? 'offline');
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      style={{ flex: '0 0 auto', minWidth: 0, padding: 12, borderBottom: '1px solid var(--lk-border)' }}
    >
      <summary>{t('remote.admin.title')}</summary>
      {open ? (
        <div style={{ maxHeight: '60vh', overflow: 'auto', paddingBlock: 12 }}>
          <RemoteSessionControls />
          {remoteProjectId ? (
            <RemoteAdministrationBody key={`${principal}:${auth.remoteTenantId}:${projectId}:${remoteProjectId}`} projectId={projectId} />
          ) : (
            <p>{t('qa.remote.link.required')}</p>
          )}
        </div>
      ) : null}
    </details>
  );
}
function RemoteAdministrationBody({ projectId }: { projectId: string }) {
  const auth = useAuth();
  const subscription = useSubscription();
  const remote = trpc.remoteAdminRouter.execute.useMutation();
  const [deployments, setDeployments] = useState<Metadata[]>([]);
  const [revisions, setRevisions] = useState<Metadata[]>([]);
  const [endpoints, setEndpoints] = useState<Metadata[]>([]);
  const [runs, setRuns] = useState<Metadata[]>([]);
  const [deployment, setDeployment] = useState('');
  const [revision, setRevision] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [name, setName] = useState('');
  const [digest, setDigest] = useState('');
  const [bindings, setBindings] = useState('{}');
  const [maintenance, setMaintenance] = useState<Metadata | null>(null);
  const [cloudSecrets, setCloudSecrets] = useState<Metadata[]>([]);
  const [cloudSecretName, setCloudSecretName] = useState('');
  const [localSecretRef, setLocalSecretRef] = useState('');
  const localSecrets = trpc.localSecretRouter.listUserProjectSecrets.useQuery({ projectId }, { enabled: auth.remoteSessionStatus === 'ready' });
  const [provider, setProvider] = useState<'generic' | 'datadog'>('generic');
  const [mapping, setMapping] = useState('{}');
  const [payload, setPayload] = useState('{}');
  const [retention, setRetention] = useState(30);
  const [confirm, setConfirm] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<Metadata | null>(null);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [result, setResult] = useState<unknown>();
  const [error, setError] = useState('');
  const ready = auth.remoteSessionStatus === 'ready';
  const busy = remote.isPending;
  const execute = async (group: 'cloud' | 'webhook', input: Record<string, unknown>, apply?: (value: unknown) => void) => {
    if (!ready || busy) return;
    setError('');
    try {
      const value = await remote.mutateAsync({ projectId, group, input });
      apply?.(value);
      if (!['list', 'listDeployments', 'listRevisions', 'listRuns', 'listSecrets', 'getSecretMaintenanceStatus'].includes(String(input.action)))
        setResult(value);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('remote.admin.failed'));
    }
  };
  const jsonAction = (action: () => void) => {
    try {
      action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('remote.admin.failed'));
    }
  };
  const loadDeployments = () => execute('cloud', { action: 'listDeployments' }, (value) => setDeployments(rows(value)));
  const loadEndpoints = () => execute('webhook', { action: 'list' }, (value) => setEndpoints(rows(value)));
  const loadRuns = () => execute('cloud', { action: 'listRuns' }, (value) => setRuns(rows(value)));
  return (
    <Grid className="lk-remote-admin-body" gap={16} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <style>{`
        .lk-remote-admin-body fieldset { display: grid; gap: 12px; padding: 12px; margin: 0; border: 1px solid var(--lk-border); border-radius: 8px; }
        .lk-remote-admin-body legend { padding-inline: 6px; font-weight: 600; }
        .lk-remote-admin-body form { display: grid; gap: 8px; align-items: end; }
        .lk-remote-admin-body label { display: grid; gap: 6px; min-width: 0; }
        .lk-remote-admin-body input:not([type="checkbox"]), .lk-remote-admin-body select, .lk-remote-admin-body textarea { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; }
        .lk-remote-admin-body button { justify-self: start; max-width: 100%; white-space: normal; text-align: left; }
        .lk-remote-admin-body .lk-remote-admin-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; }
        .lk-remote-admin-body .lk-remote-admin-run { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; padding-block: 6px; }
        .lk-remote-admin-body .lk-remote-admin-run code { overflow-wrap: anywhere; word-break: break-word; }
        .lk-remote-admin-body .lk-remote-admin-confirm { display: flex; gap: 8px; align-items: flex-start; }
        .lk-remote-admin-body p { margin: 0; line-height: 1.5; }
      `}</style>
      <p>{t('subscription.w12.feature.summary')}</p>
      {error ? <p role="alert">{error}</p> : null}
      <fieldset disabled={!ready || busy} style={{ minWidth: 0 }}>
        <legend>{t('remote.admin.cloudSecrets')}</legend>
        <p>{t('remote.admin.cloudSecretsScope')}</p>
        <Button onClick={() => void execute('cloud', { action: 'listSecrets' }, (value) => setCloudSecrets(rows(value)))}>
          {t('remote.admin.loadCloudSecrets')}
        </Button>
        <Button onClick={() => void execute('cloud', { action: 'getSecretMaintenanceStatus' }, (value) => setMaintenance(value as Metadata))}>
          {t('remote.admin.credentialMaintenance')}
        </Button>
        {maintenance ? (
          <dl aria-label={t('remote.admin.credentialMaintenance')}>
            {(['reserved', 'promoted', 'retired'] as const).map((state) => (
              <div key={state}>
                <dt>{t(`remote.admin.maintenance.${state}`)}</dt>
                <dd>{Number((maintenance.counts as Metadata)?.[state] ?? 0)}</dd>
              </div>
            ))}
            <dt>{t('remote.admin.maintenance.cleanupFailures')}</dt>
            <dd>{Number(maintenance.cleanupFailures ?? 0)}</dd>
            <dt>{t('remote.admin.maintenance.lastCheckedAt')}</dt>
            <dd>{typeof maintenance.lastCheckedAt === 'string' ? maintenance.lastCheckedAt : t('remote.admin.maintenance.notChecked')}</dd>
          </dl>
        ) : null}
        {cloudSecrets.map((secret) => (
          <div key={String(secret.id)} className="lk-remote-admin-run">
            <span>
              {String(secret.name)} · <code>{String(secret.id)}</code> · {String(secret.status)}
            </span>
            <Button
              disabled={!subscription.canManageSecrets || !localSecretRef || secret.status !== 'active'}
              onClick={() =>
                void execute(
                  'cloud',
                  { action: 'rotateSecret', secretId: String(secret.id), localSecretRef },
                  () => void execute('cloud', { action: 'listSecrets' }, (value) => setCloudSecrets(rows(value))),
                )
              }
            >
              {t('remote.admin.rotateCloudSecret')}
            </Button>
            <Button disabled={!subscription.canManageSecrets || secret.status !== 'active'} onClick={() => setPendingRevoke(secret)}>
              {t('remote.admin.revokeCloudSecret')}
            </Button>
          </div>
        ))}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!subscription.canManageSecrets || !localSecretRef || !/^[A-Z][A-Z0-9_]{1,127}$/.test(cloudSecretName.trim())) return;
            void execute('cloud', { action: 'createSecret', name: cloudSecretName.trim(), localSecretRef }, () => {
              setCloudSecretName('');
              setLocalSecretRef('');
              void execute('cloud', { action: 'listSecrets' }, (value) => setCloudSecrets(rows(value)));
            });
          }}
        >
          <label>
            {t('remote.admin.cloudSecretName')}
            <input value={cloudSecretName} onChange={(event) => setCloudSecretName(event.target.value)} maxLength={128} pattern="[A-Z][A-Z0-9_]{1,127}" />
          </label>
          <label>
            {t('remote.admin.localCredential')}
            <select value={localSecretRef} onChange={(event) => setLocalSecretRef(event.target.value)}>
              <option value="">{t('remote.admin.chooseLocalCredential')}</option>
              {(localSecrets.data ?? []).map((secret) => (
                <option key={secret.id} value={secret.id}>
                  {secret.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={!subscription.canManageSecrets || !localSecretRef || !/^[A-Z][A-Z0-9_]{1,127}$/.test(cloudSecretName.trim())}>
            {t('remote.admin.createCloudSecret')}
          </Button>
        </form>
      </fieldset>
      <fieldset disabled={!ready || busy} style={{ minWidth: 0 }}>
        <legend>{t('remote.admin.cloud')}</legend>
        <Button onClick={() => void loadDeployments()}>{t('remote.admin.loadDeployments')}</Button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!subscription.canRunInCloud || !name.trim()) return;
            void execute('cloud', { action: 'createDeployment', name: name.trim() }, () => {
              setName('');
              void loadDeployments();
            });
          }}
        >
          <label>
            {t('remote.admin.deploymentName')}
            <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
          </label>
          <Button type="submit" disabled={!subscription.canRunInCloud || !name.trim()}>
            {t('remote.admin.createDeployment')}
          </Button>
        </form>
        <label>
          {t('remote.admin.deployment')}
          <select
            value={deployment}
            onChange={(event) => {
              setDeployment(event.target.value);
              setRevisions([]);
              setRevision('');
              setRequestKey(crypto.randomUUID());
              setConfirm(false);
            }}
          >
            <option value="">{t('remote.admin.chooseDeployment')}</option>
            {deployments.map((row) => (
              <option key={String(row.id)} value={String(row.id)}>
                {String(row.name ?? row.id)}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={!deployment} onClick={() => void execute('cloud', { action: 'listRevisions', id: deployment }, (value) => setRevisions(rows(value)))}>
          {t('remote.admin.loadRevisions')}
        </Button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!subscription.canRunInCloud || !deployment || !digest.trim()) return;
            jsonAction(() => {
              const parsed = objectJson(bindings);
              if (Object.values(parsed).some((value) => typeof value !== 'string' || !value.trim())) throw new Error(t('remote.admin.secretBindingsInvalid'));
              void execute(
                'cloud',
                { action: 'createRevision', id: deployment, artifactDigest: digest.trim(), bindings: parsed },
                () => void execute('cloud', { action: 'listRevisions', id: deployment }, (value) => setRevisions(rows(value))),
              );
            });
          }}
        >
          <label>
            {t('remote.admin.artifactDigest')}
            <input value={digest} onChange={(event) => setDigest(event.target.value)} />
          </label>
          <label>
            {t('remote.admin.secretBindings')}
            <textarea value={bindings} onChange={(event) => setBindings(event.target.value)} rows={3} spellCheck={false} />
          </label>
          <Button type="submit" disabled={!subscription.canRunInCloud || !deployment || !digest.trim()}>
            {t('remote.admin.createRevision')}
          </Button>
        </form>
        <label>
          {t('remote.admin.revision')}
          <select
            value={revision}
            onChange={(event) => {
              setRevision(event.target.value);
              setConfirm(false);
            }}
          >
            <option value="">{t('remote.admin.chooseRevision')}</option>
            {revisions.map((row) => (
              <option key={String(row.id)} value={String(row.id)}>
                {String(row.revision ?? row.id)} · {String(row.id)}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!subscription.canRunInCloud || !deployment || !revision}
          onClick={() => void execute('cloud', { action: 'activateDeployment', id: deployment, revisionId: revision })}
        >
          {t('remote.admin.activate')}
        </Button>
        <Grid as="label" gap={6}>
          {t('remote.admin.payload')}
          <textarea
            rows={3}
            value={payload}
            onChange={(event) => {
              setPayload(event.target.value);
              setRequestKey(crypto.randomUUID());
            }}
          />
        </Grid>
        <div className="lk-remote-admin-actions">
          <Button
            disabled={!subscription.canRunInCloud || !deployment}
            onClick={() =>
              jsonAction(
                () => void execute('cloud', { action: 'createRun', deploymentId: deployment, input: objectJson(payload), requestKey }, () => void loadRuns()),
              )
            }
          >
            {t('remote.admin.createRun')}
          </Button>
          <Button onClick={() => setRequestKey(crypto.randomUUID())}>{t('remote.admin.newRequest')}</Button>
          <Button onClick={() => void loadRuns()}>{t('remote.admin.loadRuns')}</Button>
        </div>
        {runs.map((run) => (
          <div key={String(run.id)} className="lk-remote-admin-run">
            <code>
              {String(run.id)} · {String(run.status)}
            </code>
            <Button onClick={() => void execute('cloud', { action: 'getRun', id: run.id })}>{t('remote.admin.inspect')}</Button>
            <Button
              disabled={!subscription.canRunInCloud || !confirm}
              onClick={() =>
                void execute('cloud', { action: 'cancelRun', id: run.id }, () => {
                  setConfirm(false);
                  void loadRuns();
                })
              }
            >
              {t('remote.admin.cancelRun')}
            </Button>
          </div>
        ))}
      </fieldset>
      <fieldset disabled={!ready || busy} style={{ minWidth: 0 }}>
        <legend>{t('remote.admin.webhooks')}</legend>
        <Button onClick={() => void loadEndpoints()}>{t('remote.admin.loadWebhooks')}</Button>
        <label>
          {t('remote.admin.provider')}
          <select value={provider} onChange={(event) => setProvider(event.target.value as 'generic' | 'datadog')}>
            <option value="generic">{t('remote.webhook.provider.generic')}</option>
            <option value="datadog">{t('remote.webhook.provider.datadog')}</option>
          </select>
        </label>
        <Grid as="label" gap={6}>
          {t('remote.admin.mapping')}
          <textarea rows={3} value={mapping} onChange={(event) => setMapping(event.target.value)} />
        </Grid>
        <Button
          disabled={!subscription.canUseWebhooks || !revision}
          onClick={() =>
            jsonAction(
              () =>
                void execute(
                  'webhook',
                  { action: 'create', deploymentRevisionId: revision, provider, mapping: objectJson(mapping) },
                  () => void loadEndpoints(),
                ),
            )
          }
        >
          {t('remote.admin.createWebhook')}
        </Button>
        <label>
          {t('remote.admin.endpoint')}
          <select
            value={endpoint}
            onChange={(event) => {
              setEndpoint(event.target.value);
              setConfirm(false);
            }}
          >
            <option value="">{t('remote.admin.chooseWebhook')}</option>
            {endpoints.map((row) => (
              <option key={String(row.id)} value={String(row.id)}>
                {String(row.publicId ?? row.id)} · {String(row.status)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('remote.admin.retention')}
          <input type="number" min={1} max={365} value={retention} onChange={(event) => setRetention(event.target.valueAsNumber)} />
        </label>
        <div className="lk-remote-admin-actions">
          <Button
            disabled={!subscription.canUseWebhooks || !endpoint || !Number.isInteger(retention) || retention < 1 || retention > 365}
            onClick={() =>
              jsonAction(
                () =>
                  void execute(
                    'webhook',
                    { action: 'update', id: endpoint, mapping: objectJson(mapping), retentionDays: retention },
                    () => void loadEndpoints(),
                  ),
              )
            }
          >
            {t('remote.admin.updateWebhook')}
          </Button>
          <Button disabled={!endpoint} onClick={() => void execute('webhook', { action: 'history', id: endpoint })}>
            {t('remote.admin.deliveries')}
          </Button>
          <Button
            disabled={!endpoint}
            onClick={() => jsonAction(() => void execute('webhook', { action: 'preview', id: endpoint, payload: objectJson(payload) }))}
          >
            {t('remote.admin.preview')}
          </Button>
          <Button
            disabled={!subscription.canUseWebhooks || !endpoint || !confirm}
            onClick={() => void execute('webhook', { action: 'rotate', id: endpoint, overlapSeconds: 0 }, () => setConfirm(false))}
          >
            {t('remote.admin.rotate')}
          </Button>
          <Button
            disabled={!subscription.canUseWebhooks || !endpoint || !confirm}
            onClick={() =>
              void execute('webhook', { action: 'disable', id: endpoint }, () => {
                setConfirm(false);
                void loadEndpoints();
              })
            }
          >
            {t('remote.admin.disable')}
          </Button>
        </div>
        <p>{t('remote.admin.credentialLocal')}</p>
      </fieldset>
      <label className="lk-remote-admin-confirm">
        <input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />
        {t('remote.admin.confirmChanges')}
      </label>
      {result !== undefined ? (
        <details>
          <summary>{t('remote.admin.readback')}</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(result, null, 2)}</pre>
        </details>
      ) : null}

      <ConfirmDialog
        isOpen={pendingRevoke !== null}
        title={t('remote.admin.revokeCloudSecret')}
        message={t('remote.admin.confirmRevokeCloudSecret')}
        confirmLabel={t('remote.admin.revokeCloudSecret')}
        isPending={busy}
        onConfirm={() => {
          const secret = pendingRevoke;
          if (!secret) return;
          setPendingRevoke(null);
          void execute(
            'cloud',
            { action: 'revokeSecret', secretId: String(secret.id) },
            () => void execute('cloud', { action: 'listSecrets' }, (value) => setCloudSecrets(rows(value))),
          );
        }}
        onCancel={() => setPendingRevoke(null)}
      />
    </Grid>
  );
}
