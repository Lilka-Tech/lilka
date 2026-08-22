import { type CSSProperties, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjectFileOverlay } from '@/client/lilka/features/code/hooks/useProjectFileOverlay';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';

const tableStyle: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 12,
};

const thStyle: CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
  fontWeight: 650,
};

const tdStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  verticalAlign: 'top',
};

export function HarnessWorkspacesContent() {
  const { projectId } = useActiveProject();
  const navigate = useNavigate();
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery(
    { id: projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(projectId) },
  );
  const projectRoot = projectQuery.data?.localFolderPath ?? '';
  const overlay = useProjectFileOverlay(projectId, projectRoot, Boolean(projectId && projectRoot));
  const integrateScope = trpc.changeScopeRouter.integrateNow.useMutation({
    onSuccess: () => void overlay.refetch(),
  });

  const rows = useMemo(() => overlay.allPendingScopes, [overlay.allPendingScopes]);

  if (!projectId) return null;

  if (!projectRoot) {
    return (
      <EmptyState
        icon="Folder"
        title="Projeto sem pasta local"
        description="Configure a pasta local do projeto para listar workspaces pendentes de integração."
        density="inline"
      />
    );
  }

  if (rows.length === 0 && !overlay.isLoading) {
    return (
      <EmptyState
        icon="GitBranch"
        title="Nenhum workspace pendente"
        description="Quando agentes alterarem arquivos no Cowork, os workspaces aparecerão aqui até você integrá-los manualmente."
        density="inline"
      />
    );
  }

  return (
    <div style={{ padding: '0 4px 12px', overflow: 'auto' }}>
      <table style={tableStyle}>
        <thead>
          <tr>
            <th style={thStyle}>Origem</th>
            <th style={thStyle}>Arquivos</th>
            <th style={thStyle}>Status</th>
            <th style={thStyle}>Conflitos</th>
            <th style={thStyle}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((scope) => {
            const fileCount = overlay.overlayEntries.filter((entry) => entry.scopeId === scope.id).length || scope.fileCount;
            const conflictCount = overlay.conflicts.filter((conflict) => conflict.entries.some((entry) => entry.scopeId === scope.id)).length;
            const ownerKind = scope.owner.kind === 'agency_task' ? 'Task' : 'Chat';
            return (
              <tr key={scope.id}>
                <td style={tdStyle}>
                  <strong style={{ display: 'block', color: 'var(--lk-fg)' }}>{scope.label}</strong>
                  <span style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>{ownerKind}</span>
                </td>
                <td style={tdStyle}>{fileCount}</td>
                <td style={tdStyle}>{scope.status}</td>
                <td style={tdStyle}>{conflictCount > 0 ? `${conflictCount} path(s)` : '—'}</td>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const params = new URLSearchParams({ scopeId: scope.id });
                        if (scope.owner.kind === 'agency_task') params.set('taskId', scope.owner.taskId);
                        if (scope.owner.kind === 'agent_run') params.set('conversationId', scope.owner.conversationId);
                        navigate(`/projects/${projectId}/code?${params.toString()}`);
                      }}
                    >
                      Abrir no Cowork
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={scope.pendingFeedback || integrateScope.isPending}
                      onClick={() => integrateScope.mutate({ scopeId: scope.id })}
                    >
                      Integrar
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
