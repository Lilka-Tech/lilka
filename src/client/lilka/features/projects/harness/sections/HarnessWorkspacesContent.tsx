import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';

const cell: CSSProperties = { padding: '9px 12px', borderBottom: '1px solid var(--lk-border)', textAlign: 'left' };

export function HarnessWorkspacesContent() {
  const { projectId } = useActiveProject();
  const roots = trpc.workspaceLineageRouter.queryWorkspaceRoots.useQuery(
    { projectId: projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(projectId), refetchInterval: 10_000 },
  );
  if (!projectId) return null;
  if (!roots.data?.length && !roots.isLoading)
    return (
      <EmptyState
        icon="Branch"
        title="Raízes gerenciadas automaticamente"
        description="A primeira conversa ou task cria a raiz da branch. Cada atuação é integrada e sincronizada pelo Lilka, sem toggles ou integração manual."
        density="inline"
      />
    );
  return (
    <div style={{ padding: '0 4px 12px', overflow: 'auto' }}>
      <p style={{ color: 'var(--lk-fg-3)', fontSize: 12, margin: '0 0 12px' }}>
        Integração automática ativa. Worktrees de trabalho permanecem isoladas para preservar autoria; publicação e retenção são controladas por raiz.
      </p>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr>
            <th style={cell}>Branch</th>
            <th style={cell}>Tipo</th>
            <th style={cell}>Sync</th>
            <th style={cell}>HEAD</th>
            <th style={cell}>Publicação</th>
          </tr>
        </thead>
        <tbody>
          {roots.data?.map((root) => (
            <tr key={root.id}>
              <td style={cell}>
                <strong>{root.branch}</strong>
              </td>
              <td style={cell}>{root.kind === 'physical_checkout' ? 'Checkout físico' : 'Worktree original'}</td>
              <td style={cell}>
                {root.status}
                {root.syncError ? ` · ${root.syncError}` : ''}
              </td>
              <td style={cell}>
                <code>{root.headSha.slice(0, 8)}</code>
              </td>
              <td style={cell}>{root.publishedAt ? new Date(root.publishedAt).toLocaleString() : 'Não publicada nesta sessão'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
