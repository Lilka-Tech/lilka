import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';

type ClientConversationListItem = Omit<ConversationListItemResponse, 'createdAt' | 'updatedAt'> & {
  createdAt: string;
  updatedAt: string;
};

type ClientProjectListItem = Omit<ProjectListItemResponse, 'createdAt' | 'updatedAt' | 'linkedAgentIds' | 'linkedAgencyIds'> & {
  id: string;
  name: string;
  emoji?: string | null;
  description?: string | null;
  linkedAgentIds: string[];
  linkedAgencyIds: string[];
  createdAt: string;
  updatedAt: string;
};

type ProjectAgentItem = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
};

type ProjectAgencyItem = {
  id: string;
  name: string;
  description?: string | null;
  emoji?: string | null;
};

export interface ProjectsMainPaneProps {
  project: ClientProjectListItem | null;
  projects: ClientProjectListItem[];
  conversations: ClientConversationListItem[];
  agents: ProjectAgentItem[];
  agencies: ProjectAgencyItem[];
  isSidebarCollapsed: boolean;
  onExpandSidebar: () => void;
  onSelectProject: (projectId: string) => void;
  onStartConversation: (input: { targetId: string; title?: string }) => void | Promise<void>;
  onOpenAgencyTasks: (agencyId: string) => void;
  onLinkAgent: (agentId: string) => void;
  onUnlinkAgent: (agentId: string) => void;
  onLinkAgency: (agencyId: string) => void;
  onUnlinkAgency: (agencyId: string) => void;
}

const headerStyle: CSSProperties = {
  padding: '12px 20px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
  flexWrap: 'wrap',
};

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
    <div style={itemStyle}>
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

export function ProjectsMainPane({
  project,
  projects,
  conversations,
  agents,
  agencies,
  isSidebarCollapsed,
  onExpandSidebar,
  onSelectProject,
  onStartConversation,
  onOpenAgencyTasks,
  onLinkAgent,
  onUnlinkAgent,
  onLinkAgency,
  onUnlinkAgency,
}: ProjectsMainPaneProps) {
  const [agentToAdd, setAgentToAdd] = useState('');
  const [agencyToAdd, setAgencyToAdd] = useState('');

  const linkedAgents = useMemo(() => {
    const ids = new Set(project?.linkedAgentIds ?? []);
    return agents.filter((agent) => ids.has(agent.id));
  }, [agents, project?.linkedAgentIds]);

  const linkedAgencies = useMemo(() => {
    const ids = new Set(project?.linkedAgencyIds ?? []);
    return agencies.filter((agency) => ids.has(agency.id));
  }, [agencies, project?.linkedAgencyIds]);

  const availableAgents = useMemo(() => {
    const ids = new Set(project?.linkedAgentIds ?? []);
    return agents.filter((agent) => !ids.has(agent.id));
  }, [agents, project?.linkedAgentIds]);

  const availableAgencies = useMemo(() => {
    const ids = new Set(project?.linkedAgencyIds ?? []);
    return agencies.filter((agency) => !ids.has(agency.id));
  }, [agencies, project?.linkedAgencyIds]);
  const relationDataUnavailable = agents.length === 0 && agencies.length === 0;

  if (!project) {
    return (
      <>
        <div style={headerStyle}>
          {isSidebarCollapsed && (
            <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
              <Icon name="Menu" size="sm" />
            </Button>
          )}
          <Icon name="Folder" size="sm" />
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>Projetos</div>
        </div>
        <div style={bodyStyle}>
          <div style={listStyle}>
            {projects.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectProject(item.id)}
                style={{ ...itemStyle, cursor: 'pointer', textAlign: 'left' }}
                title={item.name}
              >
                <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{item.emoji || '📁'}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)' }}>{item.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{formatDate(item.updatedAt)}</div>
                </div>
              </button>
            ))}
          </div>
          {projects.length === 0 && (
            <EmptyState
              icon="FolderOpen"
              title="Nenhum projeto criado"
              description="Crie um projeto pela barra lateral para agrupar conversas, agentes e agências."
              density="inline"
              role="note"
            />
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <div style={headerStyle}>
        {isSidebarCollapsed && (
          <Button variant="ghost" size="sm" iconOnly onClick={onExpandSidebar} aria-label="Abrir lista">
            <Icon name="Menu" size="sm" />
          </Button>
        )}
        <span style={{ fontSize: 16 }}>{project.emoji || '📁'}</span>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {project.name}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>Atualizado em {formatDate(project.updatedAt)}</div>
        </div>
      </div>
      <div style={bodyStyle}>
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

        {relationDataUnavailable && (
          <InlineStatus compact tone="warning">
            Nenhum agente ou agência foi carregado para vincular a este projeto. Recarregue a lista se o catálogo local já estiver configurado.
          </InlineStatus>
        )}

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
                onLinkAgent(agentToAdd);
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
                emoji={agent.emoji}
                name={agent.name}
                description={agent.description}
                onChat={() => void onStartConversation({ targetId: agent.id, title: `Chat com ${agent.name}` })}
                onRemove={() => onUnlinkAgent(agent.id)}
              />
            ))}
          </div>
          {linkedAgents.length === 0 && (
            <EmptyState
              icon="Agents"
              title="Nenhum agente vinculado"
              description="Selecione um agente disponível para iniciar conversas dentro deste projeto."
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
                onLinkAgency(agencyToAdd);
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
                emoji={agency.emoji}
                name={agency.name}
                description={agency.description}
                onChat={() => onOpenAgencyTasks(agency.id)}
                onRemove={() => onUnlinkAgency(agency.id)}
              />
            ))}
          </div>
          {linkedAgencies.length === 0 && (
            <EmptyState
              icon="Agency"
              title="Nenhuma agência vinculada"
              description="Vincule uma agência para abrir tarefas e acompanhar execuções a partir do projeto."
              density="inline"
              role="note"
            />
          )}
        </section>

        <section style={sectionStyle}>
          <div style={sectionTitleStyle}>Conversas do projeto</div>
          <div style={listStyle}>
            {conversations.map((conversation) => (
              <div key={conversation.id} style={itemStyle}>
                <Icon name={conversation.kind === ConversationKind.AGENCY ? 'Agency' : 'Agents'} size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {conversation.title}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>{formatDate(conversation.updatedAt)}</div>
                </div>
              </div>
            ))}
          </div>
          {conversations.length === 0 && (
            <EmptyState
              icon="Chat"
              title="Nenhuma conversa neste projeto"
              description="Inicie uma conversa com um agente vinculado para manter o histórico dentro deste contexto."
              density="inline"
              role="note"
            />
          )}
        </section>
      </div>
    </>
  );
}
