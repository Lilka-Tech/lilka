import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';

interface HarnessAgentsContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgentsContent({ toast }: HarnessAgentsContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { unlinkAgent } = useProjects();
  const projectId = scope?.projectId ?? '';
  const linkedAgents = scope?.linkedAgents ?? [];

  const mutateProjectRelation = useCallback(
    // biome-ignore lint/suspicious/noExplicitAny: dynamic mutation type
    (mutation: any, payload: { projectId: string; agentId?: string }, successMessage: string, errorMessage: string) => {
      mutation.mutate(payload as never, {
        onSuccess: () => {
          toast.showSuccess(successMessage);
          refetchProject();
        },
        onError: (err: Error) => toast.showError(err.message ?? errorMessage),
      });
    },
    [refetchProject, toast],
  );

  return (
    <>
      <div style={harnessEntityGridStyle}>
        {linkedAgents.map((agent) => (
          <div key={agent.id} style={harnessLinkedEntityStyle}>
            <div style={harnessLinkedEntityHeaderStyle}>
              <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{agent.emoji || '•'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agent.name}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agent.description || 'Sem descrição'}
                </div>
              </div>
            </div>
            <div style={harnessLinkedEntityActionsStyle}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  mutateProjectRelation(unlinkAgent, { projectId, agentId: agent.id }, 'Agente desvinculado do projeto', 'Erro ao desvincular agente')
                }
                style={{ color: 'var(--lk-err)' }}
              >
                <Icon name="X" size="sm" /> Desvincular
              </Button>
            </div>
          </div>
        ))}
      </div>

      {linkedAgents.length === 0 && (
        <EmptyState
          icon="Agents"
          title="Nenhum agente vinculado"
          description="Crie ou importe agentes no Workshop para disponibilizá-los no Broker e no Cowork deste projeto."
          density="inline"
          role="note"
          actions={[{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agents')) }]}
        />
      )}
    </>
  );
}
