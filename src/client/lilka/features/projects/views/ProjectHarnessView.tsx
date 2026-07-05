import { type CSSProperties, useCallback, useMemo, useState } from 'react';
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
import { ProjectTeamPanel } from '../components/ProjectTeamPanel';
import { ShareProjectBanner } from '../components/ShareProjectBanner';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { projectWorkspacePath } from '../projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '../types';

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

const listStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
  gap: 8,
};

const itemStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  padding: 12,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
};

const metricStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  padding: '10px 12px',
  minWidth: 120,
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  minWidth: 0,
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  minWidth: 0,
};

const relationSelectStyle: CSSProperties = {
  minWidth: 0,
  flex: '1 1 220px',
  maxWidth: 320,
  height: 32,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  padding: '0 8px',
  fontSize: 12.5,
};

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
  icon,
  name,
  description,
  onChat,
  onRemove,
}: {
  icon?: string | null;
  image?: string | null;
  name: string;
  description?: string | null;
  onChat: () => void;
  onRemove: () => void;
}) {
  return (
    <div style={itemStyle}>
      <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{icon || '•'}</span>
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

export function ProjectHarnessView() {
  const navigate = useNavigate();
  const { scope, projectId, isShared, refetch: refetchProject } = useActiveProject();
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (mutation: any, payload: { projectId: string; agentId?: string; agencyId?: string }, successMessage: string, errorMessage: string) => {
      mutation.mutate(payload as never, {
        onSuccess: () => {
          showSuccess(successMessage);
          refetchProject();
        },
        onError: (err) => showError(err.message ?? errorMessage),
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
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={bodyStyle}>
        {!isShared ? <ShareProjectBanner projectId={projectId} projectName={project.name} /> : null}
        <ProjectTeamPanel />
        <section style={sectionStyle}>
          {project.description ? (
            <div style={{ maxWidth: 780, color: 'var(--lk-fg-2)', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{project.description}</div>
          ) : (
            <InlineStatus compact role="note">
              Adicione uma descrição para deixar claro o objetivo deste projeto.
            </InlineStatus>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <div style={metricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Conversas</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{conversations.length}</div>
            </div>
            <div style={metricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agentes</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgents.length}</div>
            </div>
            <div style={metricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agências</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgencies.length}</div>
            </div>
          </div>
        </section>

        <section style={sectionStyle}>
          <div style={sectionHeaderStyle}>
            <div style={sectionTitleStyle}>Agentes do projeto</div>
            <div style={{ flex: 1 }} />
            <select
              value={agentToAdd}
              onChange={(event) => setAgentToAdd(event.target.value)}
              style={relationSelectStyle}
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
          <div style={listStyle}>
            {linkedAgents.map((agent) => (
              <EntityRow
                key={agent.id}
                icon={agent.icon}
                image={agent.image}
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
        </section>

        <section style={sectionStyle}>
          <div style={sectionHeaderStyle}>
            <div style={sectionTitleStyle}>Agências do projeto</div>
            <div style={{ flex: 1 }} />
            <select
              value={agencyToAdd}
              onChange={(event) => setAgencyToAdd(event.target.value)}
              style={relationSelectStyle}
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
          <div style={listStyle}>
            {linkedAgencies.map((agency) => (
              <EntityRow
                key={agency.id}
                icon={agency.icon}
                image={agency.image}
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
        </section>

        <section style={sectionStyle}>
          <div style={sectionTitleStyle}>Conversas do projeto</div>
          <div style={listStyle}>
            {conversations.map((conversation) => (
              <button
                key={conversation.id}
                type="button"
                onClick={() => openConversation(conversation)}
                style={{ ...itemStyle, cursor: 'pointer', textAlign: 'left', width: '100%' }}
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
        </section>
      </div>
      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}
