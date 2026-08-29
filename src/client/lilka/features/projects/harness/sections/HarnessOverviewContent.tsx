import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessMetricIconColors, harnessMetricIconStyle, harnessMetricValueStyle } from '../../harnessUiShared';
import styles from '../HarnessEditorial.module.css';

const HARNESS_SCOPE_SURFACES: Array<{ label: string; icon: IconName }> = [
  { label: 'Broker', icon: 'Chat' },
  { label: 'Cowork', icon: 'Code' },
  { label: 'Tasks', icon: 'Check' },
  { label: 'Memórias', icon: 'Brain' },
  { label: 'Browser', icon: 'Web' },
  { label: 'Gravações', icon: 'PlayO' },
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
  const snapshotQuery = trpc.projectRouter.buildProjectSnapshot.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const snapshot = snapshotQuery.data;

  return (
    <>
      <section className={styles.projectHero} aria-label="Identidade do projeto">
        <div style={{ minWidth: 0 }}>
          <div className={styles.projectName}>{project?.name ?? 'Projeto atual'}</div>
          {project?.localFolderPath ? (
            <div className={styles.projectPath} title={project.localFolderPath}>
              {project.localFolderPath}
            </div>
          ) : null}
          {project?.description ? (
            <div className={styles.projectDescription}>{project.description}</div>
          ) : (
            <div className={styles.projectDescription}>Adicione uma descrição na Configuração para deixar claro o objetivo deste projeto.</div>
          )}
        </div>
        <InlineStatus tone="info" compact role="status">
          {project?.remoteId ? 'Sincronizado' : 'Projeto local'}
        </InlineStatus>
      </section>

      <section className={styles.scopeSection} aria-label="Escopo do Harness">
        <div className={styles.eyebrow}>Afeta neste projeto</div>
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
        <MetricCard icon="conversations" label="Conversas" value={conversations.length} />
        <MetricCard icon="agents" label="Agentes vinculados" value={linkedAgents.length} />
        <MetricCard icon="agencies" label="Agências vinculadas" value={linkedAgencies.length} />
        <MetricCard icon="tasks" label="Tasks e execuções" value={snapshot?.tasks.items.length ?? '—'} />
        <MetricCard icon="browser" label="Sessões Browser" value={snapshot?.browserSessions.length ?? '—'} />
        <MetricCard icon="commands" label="Commands do Harness" value={commandsQuery.data?.length ?? '—'} />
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
        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{label}</div>
      </div>
      <div style={harnessMetricValueStyle}>{value}</div>
    </div>
  );
}
