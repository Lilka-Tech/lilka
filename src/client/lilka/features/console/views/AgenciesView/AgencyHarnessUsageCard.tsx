import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { findProjectsUsingAgency } from '@/client/lilka/features/agencies/agencyPresentation';
import { projectWorkspacePath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';

export interface AgencyHarnessUsageCardProps {
  agencyId: string;
}

/**
 * Lists projects that linked this agency in Harness and recent agency conversations.
 */
export function AgencyHarnessUsageCard({ agencyId }: AgencyHarnessUsageCardProps) {
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({}, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];
  const conversations = conversationsQuery.data ?? [];

  const linkedProjects = useMemo(() => findProjectsUsingAgency(projects, agencyId), [agencyId, projects]);

  const agencyConversations = useMemo(
    () => conversations.filter((conversation) => conversation.kind === 'agency' && conversation.targetId === agencyId).slice(0, 5),
    [agencyId, conversations],
  );

  const isLoading = projectsQuery.isLoading || conversationsQuery.isLoading;
  const hasError = projectsQuery.isError || conversationsQuery.isError;
  const empty = !isLoading && !hasError && linkedProjects.length === 0 && agencyConversations.length === 0;

  return (
    <Card title="Onde é usada" subtitle="Vínculos de Harness em projetos e conversas de agência">
      {isLoading ? <InlineStatus compact>Carregando projetos e conversas vinculadas.</InlineStatus> : null}
      {hasError ? (
        <InlineStatus tone="error" compact>
          Não foi possível carregar o uso desta agência. {projectsQuery.error?.message ?? conversationsQuery.error?.message}
        </InlineStatus>
      ) : null}

      {!isLoading && !hasError && !empty ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Projetos (Harness)</div>
            {linkedProjects.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
                Nenhum projeto vinculou esta agência. O registro global continua no Workshop; projetos expõem o workflow em Chat e Cowork quando vinculados no
                Harness.
              </div>
            ) : (
              linkedProjects.map((project) => (
                <Link
                  key={project.id}
                  to={`${projectWorkspacePath(project.id, 'harness')}`}
                  style={{
                    padding: '6px 8px',
                    background: 'var(--lk-bg-2)',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 6,
                    fontSize: 11.5,
                    color: 'var(--lk-fg)',
                    textDecoration: 'none',
                    minWidth: 0,
                  }}
                >
                  <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {project.emoji ? `${project.emoji} ` : ''}
                    {project.name}
                  </div>
                  <div style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, marginTop: 2 }}>Abrir Harness do projeto</div>
                </Link>
              ))
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>Conversas recentes</div>
            {agencyConversations.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>Nenhuma conversa de agência registrada para este workflow.</div>
            ) : (
              agencyConversations.map((conversation) => (
                <div
                  key={conversation.id}
                  style={{
                    padding: '6px 8px',
                    background: 'var(--lk-bg-2)',
                    border: '1px solid var(--lk-border)',
                    borderRadius: 6,
                    fontSize: 11.5,
                    minWidth: 0,
                  }}
                >
                  <div style={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{conversation.title}</div>
                  <div style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, marginTop: 2 }}>
                    {conversation.surface === 'code' || conversation.surface === 'cowork' ? 'Cowork' : 'Chat'}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {empty ? (
        <EmptyState
          icon="Agency"
          title="Ainda sem vínculos"
          description="Vincule esta agência no Harness de um projeto ou inicie uma conversa de agência para ver o uso aqui."
          density="inline"
          role="status"
        />
      ) : null}
    </Card>
  );
}
