import { hashKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t } from '@/client/lilka/i18n';
import { apiTrpc } from '@/client/lilka/service';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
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
    <section aria-label={t('remote.admin.session.control')} style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      <p role="status">{t(`remote.admin.session.${auth.remoteSessionStatus ?? 'disconnected'}`)}</p>
      {error || tenants.error ? <p role="alert">{t('remote.admin.session.error')}</p> : null}
      <label style={{ display: 'grid', gap: 6, minWidth: 0 }}>
        {t('remote.admin.tenant')}
        <select
          aria-label={t('remote.admin.tenant')}
          value={selected}
          disabled={busy || !auth.isAuthenticated || auth.isMockAuth}
          onChange={(event) => setSelected(event.target.value)}
          style={{ maxWidth: '100%' }}
        >
          <option value="">{t('remote.admin.chooseTenant')}</option>
          {(tenants.data ?? []).map((tenant) => (
            <option key={tenant.id} value={tenant.id} disabled={tenant.status !== 'active'}>
              {tenant.name} ({tenant.role})
            </option>
          ))}
        </select>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button disabled={busy || !selected || !auth.isAuthenticated || auth.isMockAuth} onClick={() => void connect()}>
          {t('remote.admin.connect')}
        </Button>
        <Button onClick={() => void tenants.refetch()}>{t('history.controls.retry')}</Button>
      </div>
    </section>
  );
}
