import { type FormEvent, useState } from 'react';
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
const rowStyle = {
  display: 'flex',
  gap: 10,
  alignItems: 'center',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 10,
} as const;
const sectionStyle = { display: 'grid', gap: 8 } as const;
type Secret = { id: string; name: string };
type SharedSecret = { secretId: string; grantorUserId: string };

/** Tier-gated management for personal, project-personal, and shared secrets. */
export function SecretsTab() {
  const { capabilities, isPaid } = useSubscription();
  const canManage = isPaid || capabilities.includes('project_secrets');
  const canShare = isPaid || capabilities.includes('cloud_sharing');
  const utils = apiTrpc.useUtils();
  const personal = apiTrpc.projectSecretRouter.listUserSecrets.useQuery();
  const shared = apiTrpc.projectSecretRouter.listSecretsSharedWithMe.useQuery();
  const projectId = useOptionalActiveProject()?.remoteId ?? null;
  const projectSecrets = apiTrpc.projectSecretRouter.listUserProjectSecrets.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });
  const create = apiTrpc.projectSecretRouter.createUserSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserSecrets.invalidate(),
  });
  const revoke = apiTrpc.projectSecretRouter.revokeUserSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserSecrets.invalidate(),
  });
  const createProject = apiTrpc.projectSecretRouter.createUserProjectSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const revokeProject = apiTrpc.projectSecretRouter.revokeUserProjectSecret.useMutation({
    onSuccess: () => void utils.projectSecretRouter.listUserProjectSecrets.invalidate(),
  });
  const reveal = apiTrpc.projectSecretRouter.revealUserSecret.useMutation();
  const revealProject = apiTrpc.projectSecretRouter.revealUserProjectSecret.useMutation();
  const revealShared = apiTrpc.projectSecretRouter.revealSharedSecret.useMutation();
  const share = apiTrpc.projectSecretRouter.shareSecret.useMutation();
  const unshare = apiTrpc.projectSecretRouter.unshareSecret.useMutation();
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [shareFor, setShareFor] = useState<string | null>(null);
  const toggleReveal = async (secretId: string, load: () => Promise<{ value: string }>) => {
    if (revealed[secretId]) {
      setRevealed((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== secretId)));
      return;
    }
    const result = await load();
    setRevealed((current) => ({ ...current, [secretId]: result.value }));
  };

  return (
    <section style={{ maxWidth: 820, display: 'grid', gap: 16 }} aria-label={uiText('secrets.title')}>
      <p style={{ color: 'var(--lk-fg-3)', fontSize: 13, margin: 0 }}>{uiText('secrets.description')}</p>
      {!canManage ? <InlineStatus tone="warning">{uiText('secrets.upgrade.pro')}</InlineStatus> : null}
      <CreateSecretForm
        enabled={canManage}
        pending={create.isPending}
        error={create.error?.message}
        onCreate={(name, value) => create.mutateAsync({ name, value }).then(() => undefined)}
      />
      <PersonalSecrets
        secrets={personal.data ?? []}
        revealed={revealed}
        canManage={canManage}
        canShare={canShare}
        revokePending={revoke.isPending}
        onReveal={(id) => toggleReveal(id, () => reveal.mutateAsync({ secretId: id }))}
        onShare={setShareFor}
        onRevoke={(id) => revoke.mutate({ secretId: id })}
      />
      {projectId ? (
        <ProjectSecrets
          secrets={projectSecrets.data ?? []}
          revealed={revealed}
          canManage={canManage}
          createPending={createProject.isPending}
          revokePending={revokeProject.isPending}
          onCreate={(name, value) => createProject.mutateAsync({ projectId, name, value }).then(() => undefined)}
          onReveal={(id) => toggleReveal(id, () => revealProject.mutateAsync({ projectId, secretId: id }))}
          onRevoke={(id) => revokeProject.mutate({ projectId, secretId: id })}
        />
      ) : null}
      <SharedSecrets secrets={shared.data ?? []} revealed={revealed} onReveal={(id) => toggleReveal(id, () => revealShared.mutateAsync({ secretId: id }))} />
      <ShareDialog
        secretId={shareFor}
        canShare={canShare}
        sharePending={share.isPending}
        unsharePending={unshare.isPending}
        error={share.error?.message}
        onClose={() => setShareFor(null)}
        onShare={(secretId, granteeUserId) => share.mutateAsync({ secretId, granteeUserId }).then(() => setShareFor(null))}
        onUnshare={(secretId, granteeUserId) => unshare.mutate({ secretId, granteeUserId })}
      />
    </section>
  );
}

function CreateSecretForm({
  enabled,
  pending,
  error,
  onCreate,
}: {
  enabled: boolean;
  pending: boolean;
  error?: string;
  onCreate: (name: string, value: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !value) return;
    void onCreate(name.trim(), value).then(() => {
      setName('');
      setValue('');
    });
  };
  if (!enabled) return <InlineStatus compact>{uiText('secrets.readonly')}</InlineStatus>;
  return (
    <>
      <form style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }} onSubmit={submit}>
        <SecretFields name={name} value={value} onName={setName} onValue={setValue} />
        <button type="submit" className="lk-btn" disabled={pending || !name.trim() || !value}>
          {uiText('secrets.create')}
        </button>
      </form>
      {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
    </>
  );
}

function SecretFields({
  name,
  value,
  onName,
  onValue,
  project = false,
}: {
  name: string;
  value: string;
  onName: (value: string) => void;
  onValue: (value: string) => void;
  project?: boolean;
}) {
  return (
    <>
      <label style={sectionStyle}>
        <span style={{ fontSize: 12 }}>{uiText('secrets.name')}</span>
        <input
          aria-label={uiText(project ? 'secrets.projectPersonal.name' : 'secrets.name')}
          value={name}
          placeholder={uiText('secrets.name.placeholder')}
          onChange={(event) => onName(event.target.value)}
          style={inputStyle}
        />
      </label>
      <label style={sectionStyle}>
        <span style={{ fontSize: 12 }}>{uiText('secrets.value')}</span>
        <input
          aria-label={uiText(project ? 'secrets.projectPersonal.value' : 'secrets.value')}
          type="password"
          value={value}
          onChange={(event) => onValue(event.target.value)}
          style={inputStyle}
        />
      </label>
    </>
  );
}

function PersonalSecrets({
  secrets,
  revealed,
  canManage,
  canShare,
  revokePending,
  onReveal,
  onShare,
  onRevoke,
}: {
  secrets: Secret[];
  revealed: Record<string, string>;
  canManage: boolean;
  canShare: boolean;
  revokePending: boolean;
  onReveal: (id: string) => Promise<void>;
  onShare: (id: string) => void;
  onRevoke: (id: string) => void;
}) {
  return (
    <div style={sectionStyle}>
      <strong>{uiText('secrets.tab.personal')}</strong>
      <EmptyList empty={!secrets.length} />
      {secrets.map((secret) => (
        <div key={secret.id} style={rowStyle}>
          <code style={{ minWidth: 180 }}>{secret.name}</code>
          <SecretValue secretId={secret.id} revealed={revealed} onReveal={onReveal} />
          {canShare ? (
            <button type="button" className="lk-btn-ghost" onClick={() => onShare(secret.id)}>
              {uiText('secrets.share')}
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className="lk-btn-ghost" onClick={() => onRevoke(secret.id)} disabled={revokePending}>
              {uiText('secrets.revoke')}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SecretValue({ secretId, revealed, onReveal }: { secretId: string; revealed: Record<string, string>; onReveal: (id: string) => Promise<void> }) {
  return (
    <>
      <code style={{ flex: 1, color: 'var(--lk-fg-3)' }}>{revealed[secretId] ?? uiText('secrets.masked')}</code>
      <button type="button" className="lk-btn-ghost" onClick={() => void onReveal(secretId)}>
        {revealed[secretId] ? uiText('secrets.hide') : uiText('secrets.reveal')}
      </button>
    </>
  );
}

function ProjectSecrets({
  secrets,
  revealed,
  canManage,
  createPending,
  revokePending,
  onCreate,
  onReveal,
  onRevoke,
}: {
  secrets: Secret[];
  revealed: Record<string, string>;
  canManage: boolean;
  createPending: boolean;
  revokePending: boolean;
  onCreate: (name: string, value: string) => Promise<void>;
  onReveal: (id: string) => Promise<void>;
  onRevoke: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !value) return;
    void onCreate(name.trim(), value).then(() => {
      setName('');
      setValue('');
    });
  };
  return (
    <div style={sectionStyle}>
      <strong>{uiText('secrets.tab.projectPersonal')}</strong>
      {canManage ? (
        <form
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'end',
            flexWrap: 'wrap',
          }}
          onSubmit={submit}
        >
          <SecretFields project name={name} value={value} onName={setName} onValue={setValue} />
          <button type="submit" className="lk-btn" disabled={createPending || !name.trim() || !value}>
            {uiText('secrets.create')}
          </button>
        </form>
      ) : null}
      <EmptyList empty={!secrets.length} />
      {secrets.map((secret) => (
        <div key={secret.id} style={rowStyle}>
          <code style={{ minWidth: 180 }}>{secret.name}</code>
          <SecretValue secretId={secret.id} revealed={revealed} onReveal={onReveal} />
          {canManage ? (
            <button type="button" className="lk-btn-ghost" onClick={() => onRevoke(secret.id)} disabled={revokePending}>
              {uiText('secrets.revoke')}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SharedSecrets({
  secrets,
  revealed,
  onReveal,
}: {
  secrets: SharedSecret[];
  revealed: Record<string, string>;
  onReveal: (id: string) => Promise<void>;
}) {
  return (
    <div style={sectionStyle}>
      <strong>{uiText('secrets.tab.shared')}</strong>
      <EmptyList empty={!secrets.length} />
      {secrets.map((entry) => (
        <div key={entry.secretId} style={rowStyle}>
          <SecretValue secretId={entry.secretId} revealed={revealed} onReveal={onReveal} />
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {uiText('secrets.shared.by')} {entry.grantorUserId}
          </span>
        </div>
      ))}
    </div>
  );
}

function EmptyList({ empty }: { empty: boolean }) {
  return empty ? <InlineStatus compact>{uiText('secrets.empty')}</InlineStatus> : null;
}

function ShareDialog({
  secretId,
  canShare,
  sharePending,
  unsharePending,
  error,
  onClose,
  onShare,
  onUnshare,
}: {
  secretId: string | null;
  canShare: boolean;
  sharePending: boolean;
  unsharePending: boolean;
  error?: string;
  onClose: () => void;
  onShare: (secretId: string, grantee: string) => Promise<void>;
  onUnshare: (secretId: string, grantee: string) => void;
}) {
  const [grantee, setGrantee] = useState('');
  if (!secretId) return null;
  return (
    <div
      role="dialog"
      aria-label={uiText('secrets.share.dialog.title')}
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        padding: 12,
        display: 'grid',
        gap: 8,
        maxWidth: 420,
      }}
    >
      <strong>{uiText('secrets.share.dialog.title')}</strong>
      {!canShare ? <InlineStatus tone="warning">{uiText('secrets.upgrade.sharing')}</InlineStatus> : null}
      <input
        aria-label={uiText('secrets.share.grantee')}
        value={grantee}
        placeholder={uiText('secrets.share.grantee')}
        onChange={(event) => setGrantee(event.target.value)}
        style={inputStyle}
      />
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="lk-btn"
          disabled={!canShare || !grantee.trim() || sharePending}
          onClick={() => void onShare(secretId, grantee.trim()).then(() => setGrantee(''))}
        >
          {uiText('secrets.share')}
        </button>
        <button
          type="button"
          className="lk-btn-ghost"
          disabled={!canShare || !grantee.trim() || unsharePending}
          onClick={() => onUnshare(secretId, grantee.trim())}
        >
          {uiText('secrets.unshare')}
        </button>
        <button type="button" className="lk-btn-ghost" onClick={onClose}>
          {uiText('secrets.hide')}
        </button>
      </div>
      {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
    </div>
  );
}
