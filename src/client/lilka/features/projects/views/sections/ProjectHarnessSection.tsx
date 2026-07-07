import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useConversations } from '@/client/lilka/hooks/useConversations';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { trpc } from '@/client/lilka/service';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { HarnessSection } from '../../components/HarnessSection';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import {
  harnessEntityGridStyle,
  harnessEntityItemStyle,
  harnessMetricGridStyle,
  harnessMetricStyle,
  harnessPageStackStyle,
  harnessRelationSelectStyle,
  harnessSectionActionsStyle,
} from '../../harnessUiShared';
import { projectWorkspacePath } from '../../projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '../../types';
import { ProjectBrowserSessionsSection } from './ProjectBrowserSessionsSection';
import { ProjectImprovementsSection } from './ProjectImprovementsSection';
import { ProjectMemoriesSection } from './ProjectMemoriesSection';
import { ProjectRecordingsSection } from './ProjectRecordingsSection';
import { ProjectTriggersSection } from './ProjectTriggersSection';

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'data indisponível';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function surfaceLabel(surface?: string | null): string {
  if (surface === ConversationSurface.CODE) return 'Code';
  if (surface === ConversationSurface.COWORK) return 'Cowork';
  return 'Chat';
}

function surfaceTab(surface?: string | null): ProjectWorkspaceTab {
  if (surface === ConversationSurface.CODE) return 'code';
  if (surface === ConversationSurface.COWORK) return 'cowork';
  return 'chat';
}

function EntityRow({
  emoji,
  name,
  description,
  onChat,
  onRemove,
}: {
  emoji?: string | null;
  name: string;
  description?: string | null;
  onChat: () => void;
  onRemove: () => void;
}) {
  return (
    <div style={harnessEntityItemStyle}>
      <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{emoji || '•'}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {description || 'Sem descrição'}
        </div>
      </div>
      <Button variant="ghost" size="sm" iconOnly aria-label={`Iniciar conversa com ${name}`} onClick={onChat}>
        <Icon name="Play" size="sm" />
      </Button>
      <Button variant="ghost" size="sm" iconOnly aria-label={`Remover ${name} do projeto`} onClick={onRemove}>
        <Icon name="X" size="sm" />
      </Button>
    </div>
  );
}

export function ProjectHarnessSection() {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { linkAgent, unlinkAgent, linkAgency, unlinkAgency } = useProjects();
  const { conversations } = useProjectConversations(scope?.projectId);
  const { create: createConversation } = useConversations({ surface: 'chat' });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });

  const [agentToAdd, setAgentToAdd] = useState('');
  const [agencyToAdd, setAgencyToAdd] = useState('');

  const project = scope?.project;
  const linkedAgents = scope?.linkedAgents ?? [];
  const linkedAgencies = scope?.linkedAgencies ?? [];
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);

  const availableAgents = useMemo(() => {
    const ids = new Set(project?.linkedAgentIds ?? []);
    return agents.filter((agent) => !ids.has(agent.id));
  }, [agents, project?.linkedAgentIds]);

  const availableAgencies = useMemo(() => {
    const ids = new Set(project?.linkedAgencyIds ?? []);
    return agencies.filter((agency) => !ids.has(agency.id));
  }, [agencies, project?.linkedAgencyIds]);

  const mutateProjectRelation = useCallback(
    // biome-ignore lint/suspicious/noExplicitAny: dynamic mutation
    (mutation: any, payload: { projectId: string; agentId?: string; agencyId?: string }, successMessage: string, errorMessage: string) => {
      mutation.mutate(payload as never, {
        onSuccess: () => {
          showSuccess(successMessage);
          refetchProject();
        },
        onError: (err: Error) => showError(err.message ?? errorMessage),
      });
    },
    [refetchProject, showError, showSuccess],
  );

  const handleStartConversation = useCallback(
    async (agentId: string, agentName: string) => {
      if (!scope?.projectId) return;
      const created = await createConversation.mutateAsync({
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        targetId: agentId,
        targetName: agentName,
        title: `Chat com ${agentName}`,
        projectId: scope.projectId,
      });
      navigate(`${projectWorkspacePath(scope.projectId, 'chat')}?conversation=${created.id}`);
      showSuccess('Conversa criada no projeto');
    },
    [createConversation, navigate, scope?.projectId, showSuccess],
  );

  const openConversation = useCallback(
    (conversation: ConversationListItemResponse) => {
      if (!scope?.projectId) return;
      const tab = surfaceTab(conversation.surface);
      navigate(`${projectWorkspacePath(scope.projectId, tab)}?conversation=${conversation.id}`);
    },
    [navigate, scope?.projectId],
  );

  if (!scope || !project) {
    return null;
  }

  return (
    <div style={harnessPageStackStyle}>
      <HarnessSection id="harness-overview" icon="FolderOpen" title="Visão geral" description="Resumo do harness compartilhado deste projeto.">
        {project.description ? (
          <div style={{ maxWidth: 780, color: 'var(--lk-fg-2)', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{project.description}</div>
        ) : (
          <InlineStatus compact role="note">
            Adicione uma descrição para deixar claro o objetivo deste projeto.
          </InlineStatus>
        )}
        <div style={harnessMetricGridStyle}>
          <div style={harnessMetricStyle}>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Conversas</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{conversations.length}</div>
          </div>
          <div style={harnessMetricStyle}>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agentes</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgents.length}</div>
          </div>
          <div style={harnessMetricStyle}>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agências</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgencies.length}</div>
          </div>
        </div>
      </HarnessSection>

      <HarnessSection
        id="harness-agents"
        icon="Agents"
        title="Agentes do projeto"
        description="Vincule agentes para compartilhar skills, MCPs e memórias via harness."
        actions={
          <div style={harnessSectionActionsStyle}>
            <select
              value={agentToAdd}
              onChange={(event) => setAgentToAdd(event.target.value)}
              style={harnessRelationSelectStyle}
              aria-label="Agente para adicionar"
              disabled={availableAgents.length === 0}
            >
              <option value="">{availableAgents.length === 0 ? 'Nenhum agente disponível' : 'Selecionar agente'}</option>
              {availableAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={!agentToAdd}
              onClick={() => {
                mutateProjectRelation(
                  linkAgent,
                  { projectId: scope.projectId, agentId: agentToAdd },
                  'Agente adicionado ao projeto',
                  'Erro ao adicionar agente',
                );
                setAgentToAdd('');
              }}
            >
              <Icon name="Plus" size="sm" /> Adicionar agente
            </Button>
          </div>
        }
      >
        <div style={harnessEntityGridStyle}>
          {linkedAgents.map((agent) => (
            <EntityRow
              key={agent.id}
              emoji={agent.emoji}
              name={agent.name}
              description={agent.description}
              onChat={() => void handleStartConversation(agent.id, agent.name)}
              onRemove={() =>
                mutateProjectRelation(unlinkAgent, { projectId: scope.projectId, agentId: agent.id }, 'Agente removido do projeto', 'Erro ao remover agente')
              }
            />
          ))}
        </div>
        {linkedAgents.length === 0 && (
          <EmptyState
            icon="Agents"
            title="Nenhum agente vinculado"
            description="Vincule agentes para compartilhar skills, MCPs e memórias via harness."
            density="inline"
            role="note"
          />
        )}
      </HarnessSection>

      <HarnessSection
        id="harness-agencies"
        icon="Agency"
        title="Agências do projeto"
        description="Vincule agências para executar workflows dentro deste projeto."
        actions={
          <div style={harnessSectionActionsStyle}>
            <select
              value={agencyToAdd}
              onChange={(event) => setAgencyToAdd(event.target.value)}
              style={harnessRelationSelectStyle}
              aria-label="Agência para adicionar"
              disabled={availableAgencies.length === 0}
            >
              <option value="">{availableAgencies.length === 0 ? 'Nenhuma agência disponível' : 'Selecionar agência'}</option>
              {availableAgencies.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agency.name}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              disabled={!agencyToAdd}
              onClick={() => {
                mutateProjectRelation(
                  linkAgency,
                  { projectId: scope.projectId, agencyId: agencyToAdd },
                  'Agência adicionada ao projeto',
                  'Erro ao adicionar agência',
                );
                setAgencyToAdd('');
              }}
            >
              <Icon name="Plus" size="sm" /> Adicionar agência
            </Button>
          </div>
        }
      >
        <div style={harnessEntityGridStyle}>
          {linkedAgencies.map((agency) => (
            <EntityRow
              key={agency.id}
              emoji={agency.emoji}
              name={agency.name}
              description={agency.description}
              onChat={() => navigate(`${projectWorkspacePath(scope.projectId, 'chat')}?agency=${agency.id}`)}
              onRemove={() =>
                mutateProjectRelation(
                  unlinkAgency,
                  { projectId: scope.projectId, agencyId: agency.id },
                  'Agência removida do projeto',
                  'Erro ao remover agência',
                )
              }
            />
          ))}
        </div>
        {linkedAgencies.length === 0 && (
          <EmptyState
            icon="Agency"
            title="Nenhuma agência vinculada"
            description="Vincule agências para executar workflows dentro deste projeto."
            density="inline"
            role="note"
          />
        )}
      </HarnessSection>

      <HarnessSection
        id="harness-conversations"
        icon="Chat"
        title="Conversas do projeto"
        description="Conversas em Chat, Code ou Cowork que usam o harness compartilhado."
      >
        <div style={harnessEntityGridStyle}>
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              onClick={() => openConversation(conversation)}
              style={{ ...harnessEntityItemStyle, cursor: 'pointer', textAlign: 'left', width: '100%' }}
            >
              <Icon name={conversation.kind === ConversationKind.AGENCY ? 'Agency' : 'Agents'} size="sm" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {conversation.title}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                  {surfaceLabel(conversation.surface)} · {formatDate(String(conversation.updatedAt))}
                </div>
              </div>
            </button>
          ))}
        </div>
        {conversations.length === 0 && (
          <EmptyState
            icon="Chat"
            title="Nenhuma conversa neste projeto"
            description="Use Chat, Code ou Cowork para iniciar trabalho com o harness compartilhado."
            density="inline"
            role="note"
          />
        )}
      </HarnessSection>

      <ProjectMemoriesSection />
      <ProjectRecordingsSection />
      <ProjectBrowserSessionsSection />
      <ProjectImprovementsSection />
      <ProjectTriggersSection />

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}
