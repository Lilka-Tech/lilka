import { useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessLinkedEntityActionsStyle, harnessLinkedEntityHeaderStyle, harnessLinkedEntityStyle } from '../../harnessUiShared';
import { projectHarnessWorkshopPath } from '../../projectWorkspaceStorage';

type AgentItem = { id: string; name: string; description?: string | null; emoji?: string | null; scopeProjectId?: string | null };

function entityGlyph(emoji: unknown): string {
  return typeof emoji === 'string' && emoji ? emoji : '•';
}

interface HarnessAgentsContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

export function HarnessAgentsContent({ toast }: HarnessAgentsContentProps) {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { linkAgent, unlinkAgent } = useProjects();
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agentTriggerRef = useRef<HTMLButtonElement>(null);
  const projectId = scope?.projectId ?? '';
  const project = scope?.project;
  const linkedAgents = scope?.linkedAgents ?? [];
  const agents = useMemo(() => (agentsQuery.data ?? []) as AgentItem[], [agentsQuery.data]);

  const availableAgents = useMemo(() => {
    const ids = new Set(project?.linkedAgentIds ?? []);
    // Project-owned intelligence is imported from Console. Harness only links global resources.
    return agents.filter((agent) => !ids.has(agent.id) && !agent.scopeProjectId);
  }, [agents, project?.linkedAgentIds]);

  const handleLinkOrCopyAgent = useCallback(
    (agentId: string) => {
      const agent = agents.find((a) => a.id === agentId);
      if (agent && !agent.scopeProjectId) {
        linkAgent.mutate({ projectId, agentId } as never, {
          onSuccess: () => {
            toast.showSuccess('Agente vinculado ao projeto');
            refetchProject();
          },
          onError: (err) => toast.showError(err.message ?? 'Erro ao vincular agente'),
        });
      }
    },
    [agents, projectId, linkAgent, refetchProject, toast],
  );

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
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 4 }}>
        <ActionMenu
          ariaLabel="Agentes disponíveis para vincular"
          items={availableAgents.map((agent) => ({
            action: agent.id,
            label: agent.name,
            icon: <span style={{ width: 18, flexShrink: 0, textAlign: 'center' }}>{entityGlyph(agent.emoji)}</span>,
          }))}
          onAction={(agentId) => handleLinkOrCopyAgent(agentId)}
          trigger={(open, toggle) => (
            <Button ref={agentTriggerRef} size="sm" onClick={toggle} disabled={availableAgents.length === 0} aria-haspopup="menu" aria-expanded={open}>
              <Icon name="Plus" size="sm" /> Vincular agente
            </Button>
          )}
        />
      </div>

      <InlineStatus compact role="note">
        Neste projeto, cada conversa executa os agentes em um workspace Git isolado. O trabalho é integrado automaticamente após o período de inatividade.
      </InlineStatus>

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
                variant="default"
                size="sm"
                onClick={() =>
                  mutateProjectRelation(unlinkAgent, { projectId, agentId: agent.id }, 'Agente desvinculado do projeto', 'Erro ao desvincular agente')
                }
                style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}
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
          description={
            availableAgents.length > 0
              ? 'Vincule um agente para iniciar conversas no Broker ou no Cowork com o harness deste projeto.'
              : 'Crie agentes no Workshop antes de vinculá-los a este projeto.'
          }
          density="inline"
          role="note"
          actions={
            availableAgents.length > 0
              ? [{ label: 'Vincular agente', variant: 'primary', onClick: () => agentTriggerRef.current?.click() }]
              : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(projectId, 'agents')) }]
          }
        />
      )}
    </>
  );
}
