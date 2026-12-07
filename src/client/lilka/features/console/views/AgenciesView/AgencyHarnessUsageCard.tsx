import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/client/lilka/components/molecules/Card';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { findProjectsUsingAgency } from '@/client/lilka/features/agencies/agencyPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import { projectWorkspacePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './AgencyHarnessUsageCard.module.css';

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
        <Stack gap={12}>
          <Stack gap={6}>
            <Text as="div" size={11} weight={700} tone="secondary">{uiText('console.projects.harness.1b4830')}</Text>
            {linkedProjects.length === 0 ? (
              <Text as="div" tone="muted" leading={1.45} className={styles.mutedSmall}>
                {uiText('console.no.projects.have.linked.this.agency.its.global.record.450ae9')}
              </Text>
            ) : (
              linkedProjects.map((project) => (
                <Link
                  key={project.id}
                  to={`${projectWorkspacePath(project.id, 'harness')}`}
                  className={styles.projectLink}
                >
                  <div className={styles.projectName}>{project.name}</div>
                  <Text as="div" tone="muted" className={styles.projectHint}>{uiText('console.open.project.harness.0f591b')}</Text>
                </Link>
              ))
            )}
          </Stack>

          <Stack gap={6}>
            <Text as="div" size={11} weight={700} tone="secondary">{uiText('components.recent.conversations.7e61e4')}</Text>
            {agencyConversations.length === 0 ? (
              <Text as="div" tone="muted" leading={1.45} className={styles.mutedSmall}>
                {uiText('console.no.agency.conversations.recorded.for.this.workflow.8356f4')}
              </Text>
            ) : (
              agencyConversations.map((conversation) => (
                <Panel
                  key={conversation.id}
                  as="div" tone="muted" radius={6} className={styles.conversationPanel}
                >
                  <div className={styles.conversationTitle}>{conversation.title}</div>
                  <Text as="div" tone="muted" className={styles.conversationSurface}>
                    {conversation.surface === 'code' || conversation.surface === 'cowork' ? 'Cowork' : 'Chat'}
                  </Text>
                </Panel>
              ))
            )}
          </Stack>
        </Stack>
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
