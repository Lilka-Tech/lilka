import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useProjectConversations } from '@/client/lilka/hooks/useProjectConversations';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import {
  harnessMetricGridStyle,
  harnessMetricIconColors,
  harnessMetricIconStyle,
  harnessMetricStyle,
  harnessMetricValueStyle,
  harnessScopeChipStyle,
  harnessScopeChipsStyle,
} from '../../harnessUiShared';

const HARNESS_SCOPE_SURFACES = ['Broker', 'Cowork', 'Tasks', 'Memórias', 'Browser', 'Gravações', 'Triggers'] as const;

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
      {project?.description ? (
        <div style={{ maxWidth: 780, color: 'var(--lk-fg-2)', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{project.description}</div>
      ) : (
        <InlineStatus compact role="note">
          Adicione uma descrição na seção de Configuração para deixar claro o objetivo deste projeto.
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
    <div style={harnessMetricStyle}>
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
