import { hashKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t } from '@/client/lilka/i18n';
import { apiTrpc } from '@/client/lilka/service';
import styles from './RemoteSessionControls.module.css';

export function RemoteSessionControls() {
  const auth = useAuth();
  const principal = auth.user && 'sub' in auth.user ? auth.user.sub : (auth.user?.email ?? 'offline');
  const tenants = apiTrpc.tenants.list.useQuery(undefined, {
    enabled: auth.isAuthenticated && !auth.isMockAuth,
    queryKeyHashFn: (key) => hashKey(['remote-tenants', principal, key]),
    gcTime: 0,
    staleTime: 0,
  });
  const [selected, setSelected] = useState(auth.remoteTenantId ?? '');
  const [organizationName, setOrganizationName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const createOrganization = apiTrpc.tenants.createOrganization.useMutation();
  const apps = apiTrpc.apps.list.useQuery(undefined, { enabled: auth.isAuthenticated && !auth.isMockAuth, staleTime: 30_000 });
  const launchApp = apiTrpc.apps.launch.useMutation();
  useEffect(() => setSelected(auth.remoteTenantId ?? ''), [auth.remoteTenantId]);
  const connect = async () => {
    setBusy(true);
    setError(false);
    try {
      if (selected !== (auth.remoteTenantId ?? '')) await auth.selectRemoteTenant(selected || null);
      else auth.retryRemoteSession();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={t('remote.admin.session.control')} className={styles.root}>
      <p role="status">{t(`remote.admin.session.${auth.remoteSessionStatus ?? 'disconnected'}`)}</p>
      {error || tenants.error ? <p role="alert">{t('remote.admin.session.error')}</p> : null}
      <label className={styles.label}>
        {t('remote.admin.tenant')}
        <select
          aria-label={t('remote.admin.tenant')}
          value={selected}
          disabled={busy || !auth.isAuthenticated || auth.isMockAuth}
          onChange={(event) => setSelected(event.target.value)}
          className={styles.controlMax}
        >
          <option value="">{t('remote.admin.chooseTenant')}</option>
          {(tenants.data ?? []).map((tenant) => (
            <option key={tenant.id} value={tenant.id} disabled={tenant.status !== 'active'}>
              {tenant.name} ({tenant.role})
            </option>
          ))}
        </select>
      </label>
      <div className={styles.actions}>
        <Button disabled={busy || !selected || !auth.isAuthenticated || auth.isMockAuth} onClick={() => void connect()}>
          {t('remote.admin.connect')}
        </Button>
        <Button onClick={() => void tenants.refetch()}>{t('history.controls.retry')}</Button>
      </div>
      <div className={styles.actions}>
        {(apps.data ?? []).map((app) => (
          <Button
            key={app.key}
            disabled={!app.enabled || !auth.isAuthenticated || auth.isMockAuth || launchApp.isPending}
            onClick={() => {
              void launchApp.mutateAsync({ key: app.key }).then((result) => {
                if (window.electronAPI?.openExternal) void window.electronAPI.openExternal(result.url);
                else window.open(result.url, '_blank', 'noopener,noreferrer');
              });
            }}
          >
            {app.enabled ? t('remote.admin.openApp') : t('remote.admin.appLocked')}: {app.name}
          </Button>
        ))}
      </div>
      <div className={styles.organization}>
        <label className={styles.labelTight}>
          {t('remote.admin.createOrganization')}
          <input
            value={organizationName}
            disabled={busy || !auth.isAuthenticated || auth.isMockAuth}
            onChange={(event) => setOrganizationName(event.target.value)}
            placeholder={t('remote.admin.organizationName')}
            className={styles.controlMax}
          />
        </label>
        <Button
          disabled={busy || organizationName.trim().length < 2 || !auth.isAuthenticated || auth.isMockAuth}
          onClick={() => {
            setBusy(true);
            setError(false);
            void createOrganization
              .mutateAsync({ name: organizationName.trim() })
              .then(async (tenant) => {
                setOrganizationName('');
                await tenants.refetch();
                setSelected(tenant.id);
              })
              .catch(() => setError(true))
              .finally(() => setBusy(false));
          }}
        >
          {t('remote.admin.createOrganizationAction')}
        </Button>
      </div>
    </section>
  );
}
