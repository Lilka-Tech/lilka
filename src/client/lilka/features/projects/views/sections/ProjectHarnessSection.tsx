import { type ReactNode, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ActionMenu } from '@/client/lilka/features/chat/components/ActionMenu';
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
  harnessLinkedEntityActionsStyle,
  harnessLinkedEntityHeaderStyle,
  harnessLinkedEntityStyle,
  harnessMetricGridStyle,
  harnessMetricStyle,
  harnessPageGroupDescStyle,
  harnessPageGroupHeaderStyle,
  harnessPageGroupStyle,
  harnessPageGroupTitleStyle,
  harnessPageStackStyle,
  harnessScopeChipStyle,
  harnessScopeChipsStyle,
  harnessSectionActionsStyle,
} from '../../harnessUiShared';
import { projectAgenciesPath, projectWorkspacePath } from '../../projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '../../types';
import { ProjectBrowserSessionsSection } from './ProjectBrowserSessionsSection';
import { ProjectConfigSection } from './ProjectConfigSection';
import { ProjectDangerSection } from './ProjectDangerSection';
import { ProjectImprovementsSection } from './ProjectImprovementsSection';
import { ProjectMemoriesSection } from './ProjectMemoriesSection';
import { ProjectRecordingsSection } from './ProjectRecordingsSection';
import { ProjectTeamSection } from './ProjectTeamSection';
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
  if (surface === ConversationSurface.COWORK) return 'code';
  return 'chat';
}

function entityGlyph(emoji: unknown): string {
  return typeof emoji === 'string' && emoji ? emoji : '•';
}

const HARNESS_SCOPE_SURFACES = ['Chat', 'Cowork', 'Memórias', 'Gravações', 'Triggers'] as const;

function HarnessPageGroup({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div style={harnessPageGroupStyle}>
      <div style={harnessPageGroupHeaderStyle}>
        <h3 style={harnessPageGroupTitleStyle}>{title}</h3>
        {description ? <p style={harnessPageGroupDescStyle}>{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

function EntityRow({
  emoji,
  name,
  description,
  onUnlink,
  onOpen,
  openLabel = 'Abrir',
}: {
  emoji?: string | null;
  name: string;
  description?: string | null;
  onUnlink: () => void;
  onOpen?: () => void;
  openLabel?: string;
}) {
  return (
    <div style={harnessLinkedEntityStyle}>
      <div style={harnessLinkedEntityHeaderStyle}>
        <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{emoji || '•'}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {description || 'Sem descrição'}
          </div>
        </div>
      </div>
      <div style={harnessLinkedEntityActionsStyle}>
        {onOpen && (
          <Button variant="default" size="sm" onClick={onOpen}>
            <Icon name="Grid" size="sm" /> {openLabel}
          </Button>
        )}
        <Button variant="default" size="sm" onClick={onUnlink} style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)' }}>
          <Icon name="X" size="sm" /> Desvincular
        </Button>
      </div>
    </div>
  );
}

export function ProjectHarnessSection() {
  const navigate = useNavigate();
  const { scope, refetch: refetchProject } = useActiveProject();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const { linkAgent, unlinkAgent, linkAgency, unlinkAgency } = useProjects();
  const { conversations } = useProjectConversations(scope?.projectId);
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });

  const agentTriggerRef = useRef<HTMLButtonElement>(null);
  const agencyTriggerRef = useRef<HTMLButtonElement>(null);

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
      <HarnessPageGroup title="Visão geral" description="Resumo do contexto compartilhado e escopo do harness neste projeto.">
        <HarnessSection id="harness-overview" icon="FolderOpen" title="Resumo do projeto" description="Objetivo e métricas do harness compartilhado.">
          {project.description ? (
            <div style={{ maxWidth: 780, color: 'var(--lk-fg-2)', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{project.description}</div>
          ) : (
            <InlineStatus compact role="note">
              Adicione uma descrição na seção de Configuração abaixo para deixar claro o objetivo deste projeto.
            </InlineStatus>
          )}
          <div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginBottom: 6 }}>Afeta neste projeto</div>
            <div style={harnessScopeChipsStyle}>
              {HARNESS_SCOPE_SURFACES.map((surface) => (
                <span key={surface} style={harnessScopeChipStyle}>
                  {surface}
                </span>
              ))}
            </div>
          </div>
          <div style={harnessMetricGridStyle}>
            <div style={harnessMetricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Conversas</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{conversations.length}</div>
            </div>
            <div style={harnessMetricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agentes vinculados</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgents.length}</div>
            </div>
            <div style={harnessMetricStyle}>
              <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agências vinculadas</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--lk-fg)' }}>{linkedAgencies.length}</div>
            </div>
          </div>
        </HarnessSection>
      </HarnessPageGroup>

      <HarnessPageGroup
        title="Recursos vinculados"
        description="Escolha quais agentes e agências podem operar neste projeto. O vínculo expõe o recurso em Chat e Cowork com o harness compartilhado."
      >
        <HarnessSection
          id="harness-agents"
          icon="Agents"
          title="Agentes vinculados"
          description="Disponíveis em Chat e Cowork neste projeto. Usam skills, MCPs e memórias do harness sem mudar a configuração global do agente."
          actions={
            <div style={harnessSectionActionsStyle}>
              <ActionMenu
                ariaLabel="Agentes disponíveis para vincular"
                items={availableAgents.map((agent) => ({
                  action: agent.id,
                  label: agent.name,
                  icon: <span style={{ width: 18, flexShrink: 0, textAlign: 'center' }}>{entityGlyph(agent.emoji)}</span>,
                }))}
                onAction={(agentId) =>
                  mutateProjectRelation(linkAgent, { projectId: scope.projectId, agentId }, 'Agente vinculado ao projeto', 'Erro ao vincular agente')
                }
                trigger={(open, toggle) => (
                  <Button ref={agentTriggerRef} size="sm" onClick={toggle} disabled={availableAgents.length === 0} aria-haspopup="menu" aria-expanded={open}>
                    <Icon name="Plus" size="sm" /> Vincular agente
                  </Button>
                )}
              />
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
                onUnlink={() =>
                  mutateProjectRelation(
                    unlinkAgent,
                    { projectId: scope.projectId, agentId: agent.id },
                    'Agente desvinculado do projeto',
                    'Erro ao desvincular agente',
                  )
                }
              />
            ))}
          </div>
          {linkedAgents.length === 0 && (
            <EmptyState
              icon="Agents"
              title="Nenhum agente vinculado"
              description={
                availableAgents.length > 0
                  ? 'Vincule um agente para iniciar conversas em Chat ou Cowork com o harness deste projeto.'
                  : 'Crie agentes no Workshop antes de vinculá-los a este projeto.'
              }
              density="inline"
              role="note"
              actions={
                availableAgents.length > 0
                  ? [{ label: 'Vincular agente', variant: 'primary', onClick: () => agentTriggerRef.current?.click() }]
                  : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate('/workshop/agents') }]
              }
            />
          )}
        </HarnessSection>

        <HarnessSection
          id="harness-agencies"
          icon="Agency"
          title="Agências vinculadas"
          description="Workflows executados neste projeto. Monitore tasks na aba Agências; o histórico detalhado fica no Chat."
          actions={
            <div style={harnessSectionActionsStyle}>
              {linkedAgencies.length > 0 && (
                <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(scope.projectId))}>
                  <Icon name="Grid" size="sm" /> Abrir Agências
                </Button>
              )}
              <ActionMenu
                ariaLabel="Agências disponíveis para vincular"
                items={availableAgencies.map((agency) => ({
                  action: agency.id,
                  label: agency.name,
                  icon: <span style={{ width: 18, flexShrink: 0, textAlign: 'center' }}>{entityGlyph(agency.emoji)}</span>,
                }))}
                onAction={(agencyId) =>
                  mutateProjectRelation(linkAgency, { projectId: scope.projectId, agencyId }, 'Agência vinculada ao projeto', 'Erro ao vincular agência')
                }
                trigger={(open, toggle) => (
                  <Button ref={agencyTriggerRef} size="sm" onClick={toggle} disabled={availableAgencies.length === 0} aria-haspopup="menu" aria-expanded={open}>
                    <Icon name="Plus" size="sm" /> Vincular agência
                  </Button>
                )}
              />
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
                onUnlink={() =>
                  mutateProjectRelation(
                    unlinkAgency,
                    { projectId: scope.projectId, agencyId: agency.id },
                    'Agência desvinculada do projeto',
                    'Erro ao desvincular agência',
                  )
                }
                onOpen={() => navigate(projectAgenciesPath(scope.projectId, agency.id))}
                openLabel="Ver kanban"
              />
            ))}
          </div>
          {linkedAgencies.length === 0 && (
            <EmptyState
              icon="Agency"
              title="Nenhuma agência vinculada"
              description={
                availableAgencies.length > 0
                  ? 'Vincule uma agência para executar e monitorar workflows na aba Agências.'
                  : 'Crie agências no Workshop antes de vinculá-las a este projeto.'
              }
              density="inline"
              role="note"
              actions={
                availableAgencies.length > 0
                  ? [{ label: 'Vincular agência', variant: 'primary', onClick: () => agencyTriggerRef.current?.click() }]
                  : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate('/workshop/agencies') }]
              }
            />
          )}
        </HarnessSection>
      </HarnessPageGroup>

      <HarnessPageGroup title="Operações do projeto" description="Atividade e ferramentas que rodam com o harness compartilhado.">
        <HarnessSection
          id="harness-conversations"
          icon="Chat"
          title="Conversas do projeto"
          description="Histórico de conversas em Chat e Cowork que usam o harness deste projeto."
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
              description="Inicie uma conversa em Chat ou Cowork com um agente ou agência vinculado."
              density="inline"
              role="note"
              actions={[{ label: 'Ir para Chat', variant: 'primary', onClick: () => navigate(projectWorkspacePath(scope.projectId, 'chat')) }]}
            />
          )}
        </HarnessSection>

        <ProjectMemoriesSection />
        <ProjectRecordingsSection />
        <ProjectBrowserSessionsSection />
        <ProjectImprovementsSection />
        <ProjectTriggersSection />
      </HarnessPageGroup>

      <HarnessPageGroup title="Configuração do projeto" description="Nome, pasta local, equipe e ações do projeto.">
        <ProjectConfigSection />
        <ProjectTeamSection />
        <ProjectDangerSection />
      </HarnessPageGroup>

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}
