import { useState } from 'react';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { apiTrpc } from '@/client/lilka/service';

const inputStyle = {
  minHeight: 36,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
} as const;

/**
 * Tier-gated management for personal secrets plus the list of secrets shared with the current user.
 * Values are always listed masked; revealing fetches the plaintext on demand. Create/revoke and
 * sharing are gated by billing entitlements (`project_secrets` / `cloud_sharing`); a user without
 * the capability sees a read-only list and an upgrade hint.
 */
export function SecretsTab() {
  const { capabilities, isPaid } = useSubscription();
  const canManage = isPaid || capabilities.includes('project_secrets');
  const canShare = isPaid || capabilities.includes('cloud_sharing');

  const utils = apiTrpc.useUtils();
  const personal = apiTrpc.projectSecretRouter.listUserSecrets.useQuery();
  const shared = apiTrpc.projectSecretRouter.listSecretsSharedWithMe.useQuery();

  // When the tab renders inside a project workspace, the cloud project id (remoteId) is available and
  // the "Personal in this project" section is shown.
  const activeProject = useOptionalActiveProject();
  const projectId = activeProject?.remoteId ?? null;
  const perProject = apiTrpc.projectSecretRouter.listUserProjectSecrets.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });
  const createPerProject = apiTrpc.projectSecretRouter.createUserProjectSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const revokePerProject = apiTrpc.projectSecretRouter.revokeUserProjectSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const revealPerProject = apiTrpc.projectSecretRouter.revealUserProjectSecret.useMutation();

  const create = apiTrpc.projectSecretRouter.createUserSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserSecrets.invalidate(),
  });
  const revoke = apiTrpc.projectSecretRouter.revokeUserSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserSecrets.invalidate(),
  });
  const reveal = apiTrpc.projectSecretRouter.revealUserSecret.useMutation();
  const revealShared = apiTrpc.projectSecretRouter.revealSharedSecret.useMutation();
  const share = apiTrpc.projectSecretRouter.shareSecret.useMutation();
  const unshare = apiTrpc.projectSecretRouter.unshareSecret.useMutation();

  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [shareFor, setShareFor] = useState<string | null>(null);
  const [grantee, setGrantee] = useState('');
  const [ppName, setPpName] = useState('');
  const [ppValue, setPpValue] = useState('');

  async function onRevealPerProject(secretId: string) {
    if (!projectId) return;
    if (revealed[secretId]) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[secretId];
        return next;
      });
      return;
    }
    const result = await revealPerProject.mutateAsync({ projectId, secretId });
    setRevealed((prev) => ({ ...prev, [secretId]: result.value }));
  }

  async function onReveal(secretId: string) {
    if (revealed[secretId]) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[secretId];
        return next;
      });
      return;
    }
    const result = await reveal.mutateAsync({ secretId });
    setRevealed((prev) => ({ ...prev, [secretId]: result.value }));
  }

  async function onRevealShared(secretId: string) {
    if (revealed[secretId]) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[secretId];
        return next;
      });
      return;
    }
    const result = await revealShared.mutateAsync({ secretId });
    setRevealed((prev) => ({ ...prev, [secretId]: result.value }));
  }

  return (
    <section style={{ maxWidth: 820, display: 'grid', gap: 16 }} aria-label={uiText('secrets.title')}>
      <p style={{ color: 'var(--lk-fg-3)', fontSize: 13, margin: 0 }}>{uiText('secrets.description')}</p>

      {!canManage ? <InlineStatus tone="warning">{uiText('secrets.upgrade.pro')}</InlineStatus> : null}

      {canManage ? (
        <form
          style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || !value) return;
            create.mutate(
              { name: name.trim(), value },
              {
                onSuccess: () => {
                  setName('');
                  setValue('');
                },
              },
            );
          }}
        >
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 12 }}>{uiText('secrets.name')}</span>
            <input
              aria-label={uiText('secrets.name')}
              value={name}
              placeholder={uiText('secrets.name.placeholder')}
              onChange={(e) => setName(e.target.value)}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 12 }}>{uiText('secrets.value')}</span>
            <input aria-label={uiText('secrets.value')} type="password" value={value} onChange={(e) => setValue(e.target.value)} style={inputStyle} />
          </label>
          <button type="submit" className="lk-btn" disabled={create.isPending || !name.trim() || !value}>
            {uiText('secrets.create')}
          </button>
        </form>
      ) : (
        <InlineStatus compact>{uiText('secrets.readonly')}</InlineStatus>
      )}
      {create.isError ? <InlineStatus tone="error">{create.error.message}</InlineStatus> : null}

      <div style={{ display: 'grid', gap: 8 }}>
        <strong>{uiText('secrets.tab.personal')}</strong>
        {personal.data && personal.data.length === 0 ? <InlineStatus compact>{uiText('secrets.empty')}</InlineStatus> : null}
        {(personal.data ?? []).map((secret) => (
          <div key={secret.id} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10 }}>
            <code style={{ minWidth: 180 }}>{secret.name}</code>
            <code style={{ flex: 1, color: 'var(--lk-fg-3)' }}>{revealed[secret.id] ?? uiText('secrets.masked')}</code>
            <button type="button" className="lk-btn-ghost" onClick={() => void onReveal(secret.id)}>
              {revealed[secret.id] ? uiText('secrets.hide') : uiText('secrets.reveal')}
            </button>
            {canShare ? (
              <button type="button" className="lk-btn-ghost" onClick={() => setShareFor(secret.id)}>
                {uiText('secrets.share')}
              </button>
            ) : null}
            {canManage ? (
              <button type="button" className="lk-btn-ghost" onClick={() => revoke.mutate({ secretId: secret.id })} disabled={revoke.isPending}>
                {uiText('secrets.revoke')}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      {projectId ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>{uiText('secrets.tab.projectPersonal')}</strong>
          {canManage ? (
            <form
              style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}
              onSubmit={(event) => {
                event.preventDefault();
                if (!ppName.trim() || !ppValue) return;
                createPerProject.mutate(
                  { projectId, name: ppName.trim(), value: ppValue },
                  {
                    onSuccess: () => {
                      setPpName('');
                      setPpValue('');
                    },
                  },
                );
              }}
            >
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 12 }}>{uiText('secrets.name')}</span>
                <input
                  aria-label={uiText('secrets.projectPersonal.name')}
                  value={ppName}
                  placeholder={uiText('secrets.name.placeholder')}
                  onChange={(e) => setPpName(e.target.value)}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 12 }}>{uiText('secrets.value')}</span>
                <input
                  aria-label={uiText('secrets.projectPersonal.value')}
                  type="password"
                  value={ppValue}
                  onChange={(e) => setPpValue(e.target.value)}
                  style={inputStyle}
                />
              </label>
              <button type="submit" className="lk-btn" disabled={createPerProject.isPending || !ppName.trim() || !ppValue}>
                {uiText('secrets.create')}
              </button>
            </form>
          ) : null}
          {perProject.data && perProject.data.length === 0 ? <InlineStatus compact>{uiText('secrets.empty')}</InlineStatus> : null}
          {(perProject.data ?? []).map((secret) => (
            <div key={secret.id} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10 }}>
              <code style={{ minWidth: 180 }}>{secret.name}</code>
              <code style={{ flex: 1, color: 'var(--lk-fg-3)' }}>{revealed[secret.id] ?? uiText('secrets.masked')}</code>
              <button type="button" className="lk-btn-ghost" onClick={() => void onRevealPerProject(secret.id)}>
                {revealed[secret.id] ? uiText('secrets.hide') : uiText('secrets.reveal')}
              </button>
              {canManage ? (
                <button
                  type="button"
                  className="lk-btn-ghost"
                  onClick={() => revokePerProject.mutate({ projectId, secretId: secret.id })}
                  disabled={revokePerProject.isPending}
                >
                  {uiText('secrets.revoke')}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: 'grid', gap: 8 }}>
        <strong>{uiText('secrets.tab.shared')}</strong>
        {shared.data && shared.data.length === 0 ? <InlineStatus compact>{uiText('secrets.empty')}</InlineStatus> : null}
        {(shared.data ?? []).map((entry) => (
          <div
            key={entry.secretId}
            style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10 }}
          >
            <code style={{ flex: 1, color: 'var(--lk-fg-3)' }}>{revealed[entry.secretId] ?? uiText('secrets.masked')}</code>
            <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
              {uiText('secrets.shared.by')} {entry.grantorUserId}
            </span>
            <button type="button" className="lk-btn-ghost" onClick={() => void onRevealShared(entry.secretId)}>
              {revealed[entry.secretId] ? uiText('secrets.hide') : uiText('secrets.reveal')}
            </button>
          </div>
        ))}
      </div>

      {shareFor ? (
        <div
          role="dialog"
          aria-label={uiText('secrets.share.dialog.title')}
          style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12, display: 'grid', gap: 8, maxWidth: 420 }}
        >
          <strong>{uiText('secrets.share.dialog.title')}</strong>
          {!canShare ? <InlineStatus tone="warning">{uiText('secrets.upgrade.sharing')}</InlineStatus> : null}
          <input
            aria-label={uiText('secrets.share.grantee')}
            value={grantee}
            placeholder={uiText('secrets.share.grantee')}
            onChange={(e) => setGrantee(e.target.value)}
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="lk-btn"
              disabled={!canShare || !grantee.trim() || share.isPending}
              onClick={() =>
                share.mutate(
                  { secretId: shareFor, granteeUserId: grantee.trim() },
                  {
                    onSuccess: () => {
                      setGrantee('');
                      setShareFor(null);
                    },
                  },
                )
              }
            >
              {uiText('secrets.share')}
            </button>
            <button
              type="button"
              className="lk-btn-ghost"
              disabled={!canShare || !grantee.trim() || unshare.isPending}
              onClick={() => unshare.mutate({ secretId: shareFor, granteeUserId: grantee.trim() })}
            >
              {uiText('secrets.unshare')}
            </button>
            <button type="button" className="lk-btn-ghost" onClick={() => setShareFor(null)}>
              {uiText('secrets.hide')}
            </button>
          </div>
          {share.isError ? <InlineStatus tone="error">{share.error.message}</InlineStatus> : null}
        </div>
      ) : null}
    </section>
  );
}
