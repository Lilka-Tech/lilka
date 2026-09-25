import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useSubscription } from '@/client/lilka/features/billing/useSubscription';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { apiTrpc } from '@/client/lilka/service';

/**
 * Resource listing of the project's secrets. Listing is always available so the
 * user can see which secrets exist for the project; creating/revealing/sharing
 * them is the paid capability (`project_secrets`), surfaced as a management hint.
 */
export function HarnessSecretsContent() {
  const { capabilities, isPaid } = useSubscription();
  const canManage = isPaid || capabilities.includes('project_secrets');
  const remoteProjectId = useOptionalActiveProject()?.remoteId ?? null;
  const projectSecrets = apiTrpc.projectSecretRouter.listUserProjectSecrets.useQuery(
    { projectId: remoteProjectId ?? '' },
    { enabled: Boolean(remoteProjectId) },
  );

  const secrets = projectSecrets.data ?? [];

  return (
    <div style={{ display: 'grid', gap: 12, padding: 4 }}>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--lk-fg-2)', lineHeight: 1.5 }}>{uiText('secrets.harness.resource.description.7c1a90')}</p>

      {!remoteProjectId ? (
        <InlineStatus compact>{uiText('secrets.harness.link.project.first.5d2b41')}</InlineStatus>
      ) : projectSecrets.isLoading ? (
        <InlineStatus compact>{uiText('secrets.harness.loading.b8e330')}</InlineStatus>
      ) : projectSecrets.error ? (
        <InlineStatus compact tone="error">
          {projectSecrets.error.message}
        </InlineStatus>
      ) : secrets.length === 0 ? (
        <InlineStatus compact>{uiText('secrets.harness.empty.a4f712')}</InlineStatus>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {secrets.map((secret: { id: string; name: string }) => (
            <li
              key={secret.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                border: '1px solid var(--lk-border)',
                borderRadius: 8,
                padding: '10px 12px',
                background: 'var(--lk-bg-2)',
              }}
            >
              <span style={{ fontFamily: 'var(--lk-ff-mono, monospace)', fontSize: 13, color: 'var(--lk-fg)' }}>{secret.name}</span>
              <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>••••••••</span>
            </li>
          ))}
        </ul>
      )}

      {!canManage ? (
        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.5 }}>{uiText('secrets.harness.management.is.paid.3f9c07')}</p>
      ) : null}
    </div>
  );
}
