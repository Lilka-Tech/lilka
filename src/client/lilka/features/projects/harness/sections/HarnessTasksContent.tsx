import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { StatusChip, type StatusKind } from '@/client/lilka/components/molecules/StatusChip';
import { editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { projectAgenciesPath, projectAgencyTaskPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { TaskResponse } from '@/server/lilka/tasks/inbound/dtos/task.dto';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { harnessEntityGridStyle, harnessEntityItemStyle } from '../../harnessUiShared';
import styles from '../HarnessEditorial.module.css';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

function formatDate(value: Date | string | undefined) {
  const date = value instanceof Date ? value : new Date(value ?? 0);
  if (Number.isNaN(date.getTime())) return uiText('logs.date.unavailable.81f86d');
  return new Intl.DateTimeFormat(UI_LOCALE, { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function formatTaskTitle(input: string | null | undefined, type: string): string {
  const clean = input?.trim();
  if (!clean) return `Task ${type}`;
  return clean.length > 90 ? `${clean.slice(0, 87)}...` : clean;
}

function mapTaskStatus(status: TaskResponse['status']): StatusKind {
  if (status === 'pending') return 'queued';
  if (status === 'running') return 'running';
  if (status === 'completed') return 'done';
  return 'error';
}

export function HarnessTasksContent() {
  const navigate = useNavigate();
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const agencyNames = useMemo(() => new Map((scope?.linkedAgencies ?? []).map((agency) => [agency.id, agency.name])), [scope?.linkedAgencies]);
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ projectId }, { enabled: Boolean(projectId), staleTime: 30_000 });
  const tasks = useMemo(
    () =>
      [...(tasksQuery.data ?? [])].sort(
        (left, right) => new Date(right.updatedAt ?? right.createdAt).getTime() - new Date(left.updatedAt ?? left.createdAt).getTime(),
      ),
    [tasksQuery.data],
  );

  const openTask = useCallback(
    (task: Pick<TaskResponse, 'id' | 'agencyId'>) => {
      if (!projectId) return;
      if (task.agencyId) {
        navigate(projectAgencyTaskPath(projectId, task.agencyId, task.id));
        return;
      }
      navigate(projectAgenciesPath(projectId));
    },
    [navigate, projectId],
  );

  return (
    <div className={editorialStyles.stack}>
      {tasksQuery.isError ? (
        <EmptyState
          icon="Check"
          title={uiText('harness.implementation.ui.06')}
          description={tasksQuery.error?.message}
          tone="error"
          density="panel"
          role="alert"
          actions={[{ label: uiText('harness.implementation.ui.01'), variant: 'secondary', onClick: () => void tasksQuery.refetch() }]}
        />
      ) : tasksQuery.isLoading ? (
        <InlineStatus compact role="status">
          {uiText('harness.implementation.ui.07')}
        </InlineStatus>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon="Check"
          title={uiText('projects.no.tasks.in.this.project.a1b2d5')}
          description={uiText('projects.run.linked.agencies.from.work.to.create.tasks.a1b2d6')}
          density="panel"
          role="note"
          actions={[{ label: uiText('projects.open.work.9312b8'), variant: 'primary', onClick: () => navigate(projectAgenciesPath(projectId)) }]}
        />
      ) : (
        <div style={harnessEntityGridStyle}>
          {tasks.map((task) => {
            const agencyName = task.agencyId ? agencyNames.get(task.agencyId) : null;
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => openTask(task)}
                className={styles.entityRow}
                style={{ ...harnessEntityItemStyle, cursor: 'pointer', textAlign: 'left', width: '100%' }}
              >
                <Icon name="Check" size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Inline gap={8} align="center" style={{ minWidth: 0 }}>
                    <Text
                      as="div"
                      size={13}
                      weight={600}
                      tone="default"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {formatTaskTitle(task.input, task.type)}
                    </Text>
                    <StatusChip status={mapTaskStatus(task.status)} />
                  </Inline>
                  <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                    {agencyName ?? uiText('console.agency.not.found.e924a6')} · {formatDate(task.updatedAt ?? task.createdAt)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
