import { type CSSProperties, type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { RemoteSessionControls } from '@/client/lilka/features/account/RemoteSessionControls';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ManagedProjectSecretsPanel } from './ManagedProjectSecretsPanel';

const stackStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 14,
  width: '100%',
  minWidth: 0,
};

const fieldStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
  minWidth: 0,
  flex: '1 1 200px',
};

const fieldLabelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
  lineHeight: '20px',
};

const inputStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  minHeight: 36,
  boxSizing: 'border-box',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
};

const formGridStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 10,
  alignItems: 'end',
  width: '100%',
};

const fullWidthStatusStyle: CSSProperties = { width: '100%', boxSizing: 'border-box' };

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: 0,
  boxSizing: 'border-box',
  gap: 10,
  alignItems: 'center',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  background: 'var(--lk-bg-2)',
};

const sectionStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10, width: '100%', minWidth: 0 };

/** Project-scoped secrets: create and use in this harness; team secrets need Lilka Cloud sync. */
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

  const projectSecrets = trpc.localSecretRouter.listUserProjectSecrets.useQuery({ projectId: localProjectId ?? '' }, { enabled: Boolean(localProjectId) });

  const createProject = trpc.localSecretRouter.createUserProjectSecret.useMutation({
    onSuccess: () => void utils.localSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const revokeProject = trpc.localSecretRouter.revokeUserProjectSecret.useMutation({
    onSuccess: () => void utils.localSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const revealProject = trpc.localSecretRouter.revealUserProjectSecret.useMutation();

  const [revealed, setRevealed] = useState<Record<string, string>>({});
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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!localProjectId || !value) return;
    const trimmedName = name.trim();
    if (!trimmedName) return;
    void createProject.mutateAsync({ projectId: localProjectId, name: trimmedName, value }).then(() => {
      setName('');
      setValue('');
    });
  };

  const loading = Boolean(localProjectId) && projectSecrets.isLoading;
  const queryError = projectSecrets.error;

  if (!localProjectId) {
    return (
      <InlineStatus compact tone="info" style={fullWidthStatusStyle}>
        {uiText('secrets.local.project.scope.needs.active.project.c9e2a1')}
      </InlineStatus>
    );
  }

  return (
    <div style={stackStyle}>
      {cloudVaultReady ? <RemoteSessionControls /> : null}
      <p style={{ margin: 0, maxWidth: '65ch', fontSize: 12.5, color: 'var(--lk-fg-2)', lineHeight: 1.5 }}>
        {uiText('secrets.harness.resource.description.7c1a90')}
      </p>

      {loading ? (
        <InlineStatus compact style={fullWidthStatusStyle}>
          {uiText('secrets.harness.loading.b8e330')}
        </InlineStatus>
      ) : queryError ? (
        <InlineStatus compact tone="error" style={fullWidthStatusStyle}>
          {queryError.message}
        </InlineStatus>
      ) : (
        <>
          <section style={sectionStyle}>
            <strong style={fieldLabelStyle}>{uiText('secrets.harness.scope.project.secrets.b2e8f1')}</strong>
            <form style={formGridStyle} onSubmit={submit}>
              <label style={fieldStyle}>
                <span style={fieldLabelStyle}>{uiText('secrets.name')}</span>
                <input
                  aria-label={uiText('secrets.projectPersonal.name')}
                  value={name}
                  placeholder={uiText('secrets.name.placeholder')}
                  onChange={(event) => setName(event.target.value)}
                  style={inputStyle}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label style={fieldStyle}>
                <span style={fieldLabelStyle}>{uiText('secrets.value')}</span>
                <input
                  aria-label={uiText('secrets.projectPersonal.value')}
                  type="password"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  style={inputStyle}
                />
              </label>
              <button type="submit" className="lk-btn" style={{ minHeight: 36 }} disabled={createProject.isPending || !name.trim() || !value}>
                {uiText('secrets.create')}
              </button>
            </form>
            {createProject.error ? (
              <InlineStatus tone="error" style={fullWidthStatusStyle}>
                {createProject.error.message}
              </InlineStatus>
            ) : null}
            {projectSecrets.data?.length === 0 ? (
              <InlineStatus compact style={fullWidthStatusStyle}>
                {uiText('secrets.harness.empty.scope.a1d6e9')}
              </InlineStatus>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8, width: '100%' }}>
                {(projectSecrets.data ?? []).map((secret) => (
                  <li key={secret.id} style={rowStyle}>
                    <code
                      style={{
                        flex: '1 1 220px',
                        minWidth: 0,
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap',
                        fontFamily: 'var(--lk-ff-mono, monospace)',
                        fontSize: 13,
                      }}
                    >
                      {secret.name}
                    </code>
                    <code style={{ flex: '1 1 100px', minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', color: 'var(--lk-fg-3)', fontSize: 12 }}>
                      {revealed[secret.id] ?? uiText('secrets.masked')}
                    </code>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, minWidth: 0 }}>
                      <button type="button" className="lk-btn-ghost" onClick={() => void toggleReveal(secret.id)}>
                        {revealed[secret.id] ? uiText('secrets.hide') : uiText('secrets.reveal')}
                      </button>
                      <button
                        type="button"
                        className="lk-btn-ghost"
                        disabled={revokeProject.isPending}
                        onClick={() => revokeProject.mutate({ projectId: localProjectId, secretId: secret.id })}
                      >
                        {uiText('secrets.revoke')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {cloudVaultReady && remoteProjectId ? (
            <ManagedProjectSecretsPanel remoteProjectId={remoteProjectId} />
          ) : (
            <InlineStatus compact tone="info" style={fullWidthStatusStyle}>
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
