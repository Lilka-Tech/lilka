import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  harnessMetricIconColors,
  harnessMetricIconStyle,
  harnessMetricStyle,
  harnessMetricValueStyle,
  harnessPageGroupDescStyle,
  harnessPageGroupHeaderStyle,
  harnessPageGroupSeparatorStyle,
  harnessPageGroupStyle,
  harnessPageGroupTitleStyle,
  harnessPageStackStyle,
  harnessScopeChipStyle,
  harnessScopeChipsStyle,
  harnessSectionActionsStyle,
  harnessTocLineStyle,
} from '../../harnessUiShared';
import { projectAgenciesPath, projectHarnessWorkshopPath, projectWorkspacePath } from '../../projectWorkspaceStorage';
import type { ProjectWorkspaceTab } from '../../types';
import { ProjectBrowserSessionsSection } from './ProjectBrowserSessionsSection';
import { ProjectCommandsSection } from './ProjectCommandsSection';
import { ProjectConfigSection } from './ProjectConfigSection';
import { ProjectDangerSection } from './ProjectDangerSection';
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
  if (surface === ConversationSurface.COWORK) return 'code';
  return 'broker';
}

function entityGlyph(emoji: unknown): string {
  return typeof emoji === 'string' && emoji ? emoji : '•';
}

const HARNESS_SCOPE_SURFACES = ['Broker', 'Cowork', 'Tasks', 'Memórias', 'Browser', 'Gravações', 'Triggers'] as const;

const sharedBoundaryItems = [
  'Prompts, Commands, skills e requisitos de modelo',
  'Conversas, tasks, comentários e traces',
  'Sessões Browser sem cookies autenticados',
  'Metadados de gravações e memórias',
  'Triggers e melhorias para revisão local',
] as const;

const privateBoundaryItems = [
  'Providers e API keys',
  'Conexões OAuth e tokens',
  'Cookies e sessões Browser autenticadas',
  'Arquivos e caminhos locais',
] as const;

const harnessTocItems = [
  { id: 'harness-overview', label: 'Resumo do projeto', level: 0 },
  { id: 'harness-sharing-boundary', label: 'Compartilhamento', level: 0 },
  { id: 'harness-agents', label: 'Agentes vinculados', level: 0 },
  { id: 'harness-agencies', label: 'Agências vinculadas', level: 0 },
  { id: 'harness-conversations', label: 'Conversas', level: 0 },
  { id: 'harness-plugins', label: 'Plugins', level: 1 },
  { id: 'harness-commands', label: 'Comandos', level: 1 },
  { id: 'harness-memories', label: 'Memórias', level: 1 },
  { id: 'harness-browser', label: 'Sessões Browser', level: 1 },
  { id: 'harness-triggers', label: 'Triggers', level: 1 },
  { id: 'harness-settings', label: 'Configuração', level: 0 },
] as const;

function HarnessTableOfContents({ counts }: { counts: Record<string, number | undefined> }) {
  const [activeId, setActiveId] = useState<string>(harnessTocItems[0].id);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    const scrollRoot = document.querySelector<HTMLElement>('.lk-project-scroll-surface');
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        if (visible[0]?.target.id) setActiveId(visible[0].target.id);
      },
      { root: scrollRoot, rootMargin: '-18% 0px -68% 0px', threshold: 0 },
    );
    const elements = harnessTocItems.map((item) => document.getElementById(item.id)).filter((element): element is HTMLElement => Boolean(element));
    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const navigateToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.history.replaceState(null, '', `#${id}`);
  };

  return (
    <nav aria-label="Table of contents" style={{ position: 'sticky', top: 16, alignSelf: 'start', paddingTop: 4 }}>
      <h2 style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.3, color: 'var(--lk-fg)' }}>Table of contents</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, position: 'relative' }}>
        <div style={harnessTocLineStyle} aria-hidden="true" />
        {harnessTocItems.map((item) => {
          const isActive = activeId === item.id;
          const isHovered = hoveredId === item.id;
          const count = counts[item.id];
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateToSection(item.id)}
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                width: '100%',
                minHeight: 26,
                padding: `4px 8px 4px ${item.level ? 18 : 14}px`,
                border: 0,
                borderLeft: isActive ? '2px solid var(--lk-accent)' : '2px solid transparent',
                borderRadius: 4,
                background: isActive ? 'var(--lk-accent-soft)' : isHovered ? 'var(--lk-bg-2)' : 'transparent',
                color: isActive ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontFamily: 'var(--lk-ff)',
                fontSize: 12,
                fontWeight: isActive ? 600 : 500,
                cursor: 'pointer',
                textAlign: 'left',
                position: 'relative',
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
              {count !== undefined ? (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    padding: '1px 5px',
                    borderRadius: 999,
                    background: isActive ? 'var(--lk-accent)' : 'var(--lk-border)',
                    color: isActive ? '#fff' : 'var(--lk-fg-3)',
                    lineHeight: 1.4,
                  }}
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function HarnessPageGroup({ title, description, children, groupKey }: { title: string; description?: string; children: ReactNode; groupKey: string }) {
  const storageKey = `lk-harness-group-${groupKey}`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'collapsed';
    } catch {
      return false;
    }
  });

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        if (next) localStorage.setItem(storageKey, 'collapsed');
        else localStorage.removeItem(storageKey);
      } catch {}
      return next;
    });
  }, [storageKey]);

  return (
    <div style={harnessPageGroupStyle}>
      <div style={harnessPageGroupHeaderStyle}>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            margin: 0,
            padding: 0,
            border: 0,
            background: 'transparent',
            cursor: 'pointer',
            width: '100%',
            textAlign: 'left',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 16,
              height: 16,
              flexShrink: 0,
              transition: 'transform 150ms ease',
              transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
              color: 'var(--lk-fg-3)',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <h3 style={{ ...harnessPageGroupTitleStyle, flex: 1 }}>{title}</h3>
        </button>
        {description ? <p style={{ ...harnessPageGroupDescStyle, paddingLeft: 24 }}>{description}</p> : null}
      </div>
      {!collapsed ? children : null}
    </div>
  );
}

function EntityRow({
  emoji,
  showGlyph = true,
  name,
  description,
  onUnlink,
  onOpen,
  openLabel = 'Abrir',
}: {
  emoji?: string | null;
  showGlyph?: boolean;
  name: string;
  description?: string | null;
  onUnlink: () => void;
  onOpen?: () => void;
  openLabel?: string;
}) {
  return (
    <div style={harnessLinkedEntityStyle}>
      <div style={harnessLinkedEntityHeaderStyle}>
        {showGlyph ? <span style={{ width: 22, flexShrink: 0, textAlign: 'center' }}>{emoji || '•'}</span> : null}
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
  const snapshotQuery = trpc.projectRouter.buildProjectSnapshot.useQuery(
    { projectId: scope?.projectId ?? '' },
    { enabled: Boolean(scope?.projectId), staleTime: 30_000 },
  );
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery(undefined, { staleTime: 30_000 });
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery(undefined, { staleTime: 30_000 });

  const agentTriggerRef = useRef<HTMLButtonElement>(null);
  const agencyTriggerRef = useRef<HTMLButtonElement>(null);

  const project = scope?.project;
  const linkedAgents = scope?.linkedAgents ?? [];
  const linkedAgencies = scope?.linkedAgencies ?? [];
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery(
    { projectId: scope?.projectId ?? '' },
    { enabled: Boolean(scope?.projectId), staleTime: 30_000 },
  );
  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);
  const agencies = useMemo(() => agenciesQuery.data ?? [], [agenciesQuery.data]);
  const snapshot = snapshotQuery.data;

  const availableAgents = useMemo(() => {
    const ids = new Set(project?.linkedAgentIds ?? []);
    return agents.filter((agent) => !ids.has(agent.id));
  }, [agents, project?.linkedAgentIds]);

  const availableAgencies = useMemo(() => {
    const ids = new Set(project?.linkedAgencyIds ?? []);
    return agencies.filter((agency) => !ids.has(agency.id));
  }, [agencies, project?.linkedAgencyIds]);

  const tocCounts = useMemo<Record<string, number | undefined>>(
    () => ({
      'harness-agents': linkedAgents.length,
      'harness-agencies': linkedAgencies.length,
      'harness-conversations': conversations.length,
      'harness-plugins': snapshot?.harness.plugins.length,
      'harness-commands': commandsQuery.data?.length,
      'harness-browser': snapshot?.browserSessions.length,
      'harness-memories': undefined,
      'harness-triggers': undefined,
    }),
    [
      linkedAgents.length,
      linkedAgencies.length,
      conversations.length,
      commandsQuery.data?.length,
      snapshot?.browserSessions.length,
      snapshot?.harness.plugins.length,
    ],
  );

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
    <div
      className="lk-harness-layout"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(180px, 220px)', gap: 32, alignItems: 'stretch', minWidth: 0 }}
    >
      <style>{`@media (max-width: 900px) { .lk-harness-layout { display: block !important; } .lk-harness-toc { display: none; } }`}</style>
      <div style={harnessPageStackStyle}>
        <HarnessPageGroup
          groupKey="overview"
          title="Visão geral"
          description="O Harness é o contrato de contexto do projeto. Ele deixa explícito o que viaja com a equipe e o que permanece nesta máquina."
        >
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
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path
                      d="M2 3.5C2 2.67 2.67 2 3.5 2h7C11.33 2 12 2.67 12 3.5v5c0 .83-.67 1.5-1.5 1.5H5l-2 2V10H3.5C2.67 10 2 9.33 2 8.5v-5z"
                      stroke={harnessMetricIconColors.conversations}
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Conversas</div>
                </div>
                <div style={harnessMetricValueStyle}>{conversations.length}</div>
              </div>
              <div style={harnessMetricStyle}>
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <circle cx="7" cy="5" r="2.5" stroke={harnessMetricIconColors.agents} strokeWidth="1.3" />
                    <path
                      d="M3.5 12c0-1.93 1.57-3.5 3.5-3.5s3.5 1.57 3.5 3.5"
                      stroke={harnessMetricIconColors.agents}
                      strokeWidth="1.3"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agentes vinculados</div>
                </div>
                <div style={harnessMetricValueStyle}>{linkedAgents.length}</div>
              </div>
              <div style={harnessMetricStyle}>
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <rect x="2" y="3" width="10" height="8" rx="1.5" stroke={harnessMetricIconColors.agencies} strokeWidth="1.3" />
                    <path d="M5 3V2M9 3V2M2 6h10" stroke={harnessMetricIconColors.agencies} strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Agências vinculadas</div>
                </div>
                <div style={harnessMetricValueStyle}>{linkedAgencies.length}</div>
              </div>
              <div style={harnessMetricStyle}>
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path d="M3 7.5l2.5 2.5L11 4" stroke={harnessMetricIconColors.tasks} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Tasks e execuções</div>
                </div>
                <div style={harnessMetricValueStyle}>{snapshot?.tasks.items.length ?? '—'}</div>
              </div>
              <div style={harnessMetricStyle}>
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <circle cx="7" cy="7" r="4.5" stroke={harnessMetricIconColors.browser} strokeWidth="1.3" />
                    <path
                      d="M2.5 7h9M7 2.5c-1.5 1.5-1.5 7.5 0 9M7 2.5c1.5 1.5 1.5 7.5 0 9"
                      stroke={harnessMetricIconColors.browser}
                      strokeWidth="1.1"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Sessões Browser</div>
                </div>
                <div style={harnessMetricValueStyle}>{snapshot?.browserSessions.length ?? '—'}</div>
              </div>
              <div style={harnessMetricStyle}>
                <div style={harnessMetricIconStyle}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path d="M4 4l6 0M4 7h4M4 10h6" stroke={harnessMetricIconColors.commands} strokeWidth="1.3" strokeLinecap="round" />
                  </svg>
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Commands do Harness</div>
                </div>
                <div style={harnessMetricValueStyle}>{commandsQuery.data?.length ?? '—'}</div>
              </div>
            </div>
          </HarnessSection>

          <HarnessSection
            id="harness-sharing-boundary"
            icon="Layers"
            title="Contrato de compartilhamento"
            description="Ao publicar o projeto, o pacote remoto preserva a continuidade do trabalho sem transportar credenciais ou acesso local."
          >
            <div style={harnessEntityGridStyle}>
              <div style={harnessEntityItemStyle}>
                <Icon name="Check" size="sm" style={{ color: 'var(--lk-ok)', flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Compartilhado com a equipe</div>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
                    {sharedBoundaryItems.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div style={harnessEntityItemStyle}>
                <Icon name="Lock" size="sm" style={{ color: 'var(--lk-info)', flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>Permanece privado neste computador</div>
                  <ul style={{ margin: '6px 0 0', paddingLeft: 16, color: 'var(--lk-fg-2)', fontSize: 11.5, lineHeight: 1.55 }}>
                    {privateBoundaryItems.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
            <InlineStatus compact role="note">
              Quando o pacote chega em outro computador, o modelo é escolhido localmente conforme os requisitos do agente. Triggers e melhorias importados
              permanecem em revisão até uma ação explícita.
            </InlineStatus>
          </HarnessSection>
        </HarnessPageGroup>

        <div style={harnessPageGroupSeparatorStyle} />

        <HarnessPageGroup
          groupKey="linked-resources"
          title="Recursos vinculados"
          description="Escolha quais agentes e agências podem operar neste projeto. O vínculo expõe o recurso no Broker e no Cowork com o harness compartilhado."
        >
          <HarnessSection
            id="harness-agents"
            icon="Agents"
            title="Agentes vinculados"
            description="Disponíveis no Broker e no Cowork deste projeto. Usam skills, MCPs e memórias do harness sem mudar a configuração global do agente."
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
                    ? 'Vincule um agente para iniciar conversas no Broker ou no Cowork com o harness deste projeto.'
                    : 'Crie agentes no Workshop antes de vinculá-los a este projeto.'
                }
                density="inline"
                role="note"
                actions={
                  availableAgents.length > 0
                    ? [{ label: 'Vincular agente', variant: 'primary', onClick: () => agentTriggerRef.current?.click() }]
                    : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(scope.projectId, 'agents')) }]
                }
              />
            )}
          </HarnessSection>

          <HarnessSection
            id="harness-agencies"
            icon="Agency"
            title="Agências vinculadas"
            description="Workflows executados neste projeto. Crie e monitore tasks na área Agências do Broker."
            actions={
              <div style={harnessSectionActionsStyle}>
                {linkedAgencies.length > 0 && (
                  <Button variant="default" size="sm" onClick={() => navigate(projectAgenciesPath(scope.projectId))}>
                    <Icon name="Grid" size="sm" /> Abrir no Broker
                  </Button>
                )}
                <ActionMenu
                  ariaLabel="Agências disponíveis para vincular"
                  items={availableAgencies.map((agency) => ({
                    action: agency.id,
                    label: agency.name,
                  }))}
                  onAction={(agencyId) =>
                    mutateProjectRelation(linkAgency, { projectId: scope.projectId, agencyId }, 'Agência vinculada ao projeto', 'Erro ao vincular agência')
                  }
                  trigger={(open, toggle) => (
                    <Button
                      ref={agencyTriggerRef}
                      size="sm"
                      onClick={toggle}
                      disabled={availableAgencies.length === 0}
                      aria-haspopup="menu"
                      aria-expanded={open}
                    >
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
                  showGlyph={false}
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
                    ? 'Vincule uma agência para executar e monitorar workflows no Broker.'
                    : 'Crie agências no Workshop antes de vinculá-las a este projeto.'
                }
                density="inline"
                role="note"
                actions={
                  availableAgencies.length > 0
                    ? [{ label: 'Vincular agência', variant: 'primary', onClick: () => agencyTriggerRef.current?.click() }]
                    : [{ label: 'Ir para Workshop', variant: 'primary', onClick: () => navigate(projectHarnessWorkshopPath(scope.projectId, 'agencies')) }]
                }
              />
            )}
          </HarnessSection>
        </HarnessPageGroup>

        <div style={harnessPageGroupSeparatorStyle} />

        <HarnessPageGroup
          groupKey="operations"
          title="Operações do projeto"
          description="Atividade e ferramentas que compõem a continuidade do trabalho. O histórico detalhado continua acessível pelos pontos de entrada originais."
        >
          <HarnessSection
            id="harness-conversations"
            icon="Chat"
            title="Conversas do projeto"
            description="Histórico de conversas do Broker e do Cowork que usam o harness deste projeto."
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
                description="Inicie uma conversa no Broker ou no Cowork com um agente ou agência vinculado."
                density="inline"
                role="note"
                actions={[{ label: 'Abrir Broker', variant: 'primary', onClick: () => navigate(projectWorkspacePath(scope.projectId, 'broker')) }]}
              />
            )}
          </HarnessSection>

          <HarnessSection
            id="harness-plugins"
            icon="Box"
            title="Plugins"
            description="Requisitos portáveis do projeto. Artefatos, paths e secrets permanecem fora do Harness."
          >
            <div style={harnessEntityGridStyle}>
              {snapshot?.harness.plugins.map((plugin) => (
                <div key={plugin.ref} style={harnessEntityItemStyle}>
                  <Icon name="Box" size="sm" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{plugin.ref}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                      {plugin.format} · {plugin.version} · {plugin.digest.slice(0, 12)} · {plugin.resolved ? 'resolvido' : 'pendente'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
                      {plugin.bindings.length} vínculo(s) · {plugin.componentRefs.length} componente(s)
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {!snapshot?.harness.plugins.length ? (
              <InlineStatus compact role="note">
                Nenhum requisito de plugin neste projeto.
              </InlineStatus>
            ) : null}
          </HarnessSection>

          <ProjectMemoriesSection />
          <ProjectCommandsSection />
          <ProjectRecordingsSection />
          <ProjectBrowserSessionsSection />
          <ProjectImprovementsSection />
          <ProjectTriggersSection />
        </HarnessPageGroup>

        <div style={harnessPageGroupSeparatorStyle} />

        <HarnessPageGroup groupKey="config" title="Configuração do projeto" description="Nome, pasta local e ações do projeto.">
          <ProjectConfigSection />
          <ProjectDangerSection />
        </HarnessPageGroup>

        <ToastRenderer toast={toast} hideToast={hideToast} />
      </div>
      <aside className="lk-harness-toc" style={{ minWidth: 0, alignSelf: 'stretch' }}>
        <HarnessTableOfContents counts={tocCounts} />
      </aside>
    </div>
  );
}
