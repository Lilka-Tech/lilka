import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { findProjectsUsingAgency } from '@/client/lilka/features/agencies/agencyPresentation';
import { projectWorkspacePath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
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
    <Card title={uiText('console.where.it.is.used.418774')} subtitle={uiText('console.harness.links.in.projects.and.agency.conversations.18a5f5')}>
      {isLoading ? <InlineStatus compact>{uiText('console.loading.linked.projects.and.conversations.c2bbfe')}</InlineStatus> : null}
      {hasError ? (
        <InlineStatus tone="error" compact>
          {uiText('console.could.not.load.this.agency.s.usage.42c5b1')} {projectsQuery.error?.message ?? conversationsQuery.error?.message}
        </InlineStatus>
      ) : null}

      {!isLoading && !hasError && !empty ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{uiText('console.projects.harness.1b4830')}</div>
            {linkedProjects.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
                {uiText('console.no.projects.have.linked.this.agency.its.global.record.450ae9')}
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
                  <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{project.name}</div>
                  <div style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, marginTop: 2 }}>{uiText('console.open.project.harness.0f591b')}</div>
                </Link>
              ))
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{uiText('components.recent.conversations.7e61e4')}</div>
            {agencyConversations.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
                {uiText('console.no.agency.conversations.recorded.for.this.workflow.8356f4')}
              </div>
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
          title={uiText('console.no.links.yet.89a18e')}
          description={uiText('console.link.this.agency.in.a.project.s.harness.or.3f1f05')}
          density="inline"
          role="status"
        />
      ) : null}
    </Card>
  );
}
