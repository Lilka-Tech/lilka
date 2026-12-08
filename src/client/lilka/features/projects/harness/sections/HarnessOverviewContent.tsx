import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessMetricIconColors, harnessMetricIconStyle, harnessMetricValueStyle } from '../../harnessUiShared';
import styles from '../HarnessEditorial.module.css';

const HARNESS_SCOPE_SURFACES: Array<{ label: string; icon: IconName }> = [
  { label: 'Broker', icon: 'Chat' },
  { label: 'Cowork', icon: 'Code' },
  { label: 'Tasks', icon: 'Check' },
  { label: uiText('projects.memories.51bd01'), icon: 'Brain' },
  { label: uiText('components.recordings.af7ab8'), icon: 'PlayO' },
  { label: 'Triggers', icon: 'Zap' },
];

interface HarnessOverviewContentProps {
  toast: { showSuccess: (msg: string) => void; showInfo: (msg: string) => void; showError: (msg: string) => void };
}

// biome-ignore lint/correctness/noUnusedFunctionParameters: toast kept for consistency with other section content props
export function HarnessOverviewContent({ toast }: HarnessOverviewContentProps) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const project = scope?.project;
  const linkedAgents = scope?.linkedAgents ?? [];
  const linkedAgencies = scope?.linkedAgencies ?? [];
  const { conversations } = useProjectConversations(projectId);
  const commandsQuery = trpc.commandRouter.queryCommands.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });

  return (
    <>
      <section className={styles.projectHero} aria-label={uiText('projects.project.identity.fb9243')}>
        <div style={{ minWidth: 0 }}>
          <div className={styles.projectName}>{project?.name ?? uiText('projects.current.project.dae5e5')}</div>
          {project?.localFolderPath ? (
            <div className={styles.projectPath} title={project.localFolderPath}>
              {project.localFolderPath}
            </div>
          ) : null}
          {project?.description ? (
            <div className={styles.projectDescription}>{project.description}</div>
          ) : (
            <div className={styles.projectDescription}>{uiText('projects.add.a.description.in.settings.to.clarify.this.project.b2d513')}</div>
          )}
        </div>
        <InlineStatus tone="info" compact role="status">
          {project?.remoteId ? uiText('components.synced.21d92e') : uiText('projects.local.project.f4c40d')}
        </InlineStatus>
      </section>

      <section className={styles.scopeSection} aria-label={uiText('components.harness.scope.66f557')}>
        <div className={styles.eyebrow}>{uiText('projects.affects.this.project.ab301e')}</div>
        <div className={styles.scopeStrip}>
          {HARNESS_SCOPE_SURFACES.map((surface) => (
            <span key={surface.label} className={styles.scopeItem}>
              <Icon name={surface.icon} size="sm" />
              {surface.label}
            </span>
          ))}
        </div>
      </section>

      <div className={styles.metrics}>
        <MetricCard icon="conversations" label={uiText('components.conversations.86d0e6')} value={conversations.length} />
        <MetricCard icon="agents" label={uiText('projects.linked.agents.1e2a03')} value={linkedAgents.length} />
        <MetricCard icon="agencies" label={uiText('projects.linked.agencies.d20415')} value={linkedAgencies.length} />
        <MetricCard icon="tasks" label={uiText('projects.tasks.and.runs.1c0514')} value={tasksQuery.data?.length ?? '—'} />
        <MetricCard icon="commands" label={uiText('components.harness.commands.18295d')} value={commandsQuery.data?.length ?? '—'} />
      </div>
    </>
  );
}

function MetricCard({ icon, label, value }: { icon: keyof typeof harnessMetricIconColors; label: string; value: number | string }) {
  const color = harnessMetricIconColors[icon];
  return (
    <div className={styles.metric}>
      <div style={harnessMetricIconStyle}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="5" stroke={color} strokeWidth="1.3" fill="none" />
        </svg>
        <Text as="div" size={11} tone="muted">
          {label}
        </Text>
      </div>
      <div style={harnessMetricValueStyle}>{value}</div>
    </div>
  );
}
