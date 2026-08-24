import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useProjectChanges } from '@/client/lilka/features/change-scopes/hooks/useProjectChanges';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { AgentFinalReportPanel } from '@/client/lilka/features/task-workflow/components/AgentFinalReportPanel';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import { trpc } from '@/client/lilka/service';
import { TaskActivityTimeline } from './TaskActivityTimeline';

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  emptyText?: string;
  originalTaskInput?: string | null;
  agentFinalReport?: string | null;
  task?: TaskLike | null;
  relatedTasks?: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
  historyError?: string | null;
  liveExecution?: ReactNode;
  /** When omitted, resolved from the task project via queryProjectById. */
  supportsConversationChanges?: boolean;
}

type ActivityTab = 'live' | 'comments' | 'actions' | 'changes';
const tabLabels: Record<ActivityTab, string> = {
  live: 'Execução em tempo real',
  comments: 'Comentários',
  actions: 'Ações dos agentes',
  changes: 'Alterações',
};

export function TaskExecutionHistory({
  records,
  messages = [],
  emptyText = 'Nenhum passo registrado para esta execução ainda.',
  originalTaskInput,
  agentFinalReport,
  task,
  relatedTasks = [],
  agencyName,
  onSelectTask,
  historyError,
  liveExecution,
  supportsConversationChanges: supportsConversationChangesProp,
}: TaskExecutionHistoryProps) {
  const [activityTab, setActivityTab] = useState<ActivityTab>('comments');
  const projectQuery = trpc.projectRouter.queryProjectById.useQuery(
    { id: task?.projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(task?.projectId) && supportsConversationChangesProp === undefined, staleTime: 30_000 },
  );
  const supportsConversationChanges = supportsConversationChangesProp ?? projectQuery.data?.supportsConversationChanges ?? false;
  const commentsQuery = trpc.taskRouter.queryTaskComments.useQuery({ taskId: task?.id ?? '', limit: 50 }, { enabled: Boolean(task?.id), staleTime: 5_000 });
  const projectChanges = useProjectChanges(
    task?.projectId ?? null,
    Boolean(task?.id && task?.projectId && supportsConversationChanges),
  );
  const taskScope = projectChanges.data?.scopes.find((scope) => scope.owner.kind === 'agency_task' && scope.owner.taskId === task?.id) ?? null;
  const changesQuery = trpc.changeScopeRouter.queryChangeScopeDiff.useQuery(
    { scopeId: taskScope?.id ?? '' },
    { enabled: Boolean(taskScope?.id), staleTime: 1_000 },
  );
  const promotionQuery = trpc.workspaceLineageRouter.queryTaskBundlePromotion.useQuery(
    { taskId: task?.id ?? '' },
    { enabled: Boolean(task?.id), staleTime: 1_000, refetchInterval: task?.id ? 5_000 : false },
  );
  const tabs = useMemo<ActivityTab[]>(() => {
    const next: ActivityTab[] = ['comments', 'live', 'actions'];
    if (supportsConversationChanges) next.push('changes');
    return next;
  }, [supportsConversationChanges]);

  useEffect(() => {
    if (!supportsConversationChanges && activityTab === 'changes') {
      setActivityTab('comments');
    }
  }, [activityTab, supportsConversationChanges]);

  return (
    <div style={historyRootStyle}>
      {task && (
        <div role="tablist" aria-label="Detalhes da task" style={tabListStyle}>
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activityTab === tab}
              onClick={() => setActivityTab(tab)}
              style={{ ...tabStyle, ...(activityTab === tab ? activeTabStyle : {}) }}
            >
              {tabLabels[tab]}
            </button>
          ))}
        </div>
      )}

      {activityTab === 'live' && (
        <div style={fullTabStyle}>{liveExecution ?? <div style={emptyStateStyle}>Nenhum registro disponível para esta execução.</div>}</div>
      )}
      {task && activityTab === 'changes' && (
        <div style={fullPanelStyle}>
          <ChangesPanel
            changes={changesQuery.data?.changes ?? []}
            isLoading={projectChanges.isLoading || changesQuery.isLoading}
            error={
              projectChanges.error instanceof Error
                ? projectChanges.error
                : changesQuery.error instanceof Error
                  ? changesQuery.error
                  : changesQuery.error
                    ? new Error(String(changesQuery.error))
                    : null
            }
            comments={new Map()}
            onAddComment={() => undefined}
            onRemoveComment={() => undefined}
            commentsEnabled={false}
            showHeader={false}
            emptyTitle="Nenhuma alteração nesta task"
            emptyDescription={
              taskScope?.freshness === 'reconciling'
                ? 'As mudanças da task estão sendo reconciliadas.'
                : 'Esta task não produziu mudanças em arquivos do projeto.'
            }
            freshness={changesQuery.data?.freshness ?? taskScope?.freshness ?? null}
            repositoryIssues={(changesQuery.data?.repositories ?? []).filter(
              (repository): repository is typeof repository & { freshness: 'stale' | 'failed' } =>
                repository.freshness === 'stale' || repository.freshness === 'failed',
            )}
            promotion={promotionQuery.data ?? null}
          />
        </div>
      )}
      {task && activityTab === 'comments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {(task.attachments ?? []).map((attachment) => {
            const filename = attachment.path.split(/[\\/]/).pop() || attachment.path;
            return (
              <div key={`${attachment.path}-${attachment.mimeType ?? ''}`} style={attachmentStyle}>
                <Icon name="Paperclip" size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--lk-fg-3)', textTransform: 'uppercase' }}>Anexo</div>
                  <div style={{ fontSize: 13, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{filename}</div>
                </div>
              </div>
            );
          })}
          {commentsQuery.isLoading && <div style={mutedTextStyle}>Carregando comentários…</div>}
          {!commentsQuery.isLoading &&
            (task.attachments?.length ?? 0) === 0 &&
            (commentsQuery.data?.comments.filter((comment) => comment.authorType === 'agent').length ?? 0) === 0 && (
              <div style={emptyStateStyle}>Nenhum comentário dos agentes ainda.</div>
            )}
          {commentsQuery.data?.comments
            .filter((comment) => comment.authorType === 'agent')
            .map((comment) => (
              <article key={comment.id} style={commentStyle}>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
                  {comment.authorName ?? 'Agente'} ·{' '}
                  {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(comment.createdAt))}
                </div>
                <div style={{ marginTop: 6, fontSize: 13.5, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {comment.body}
                </div>
              </article>
            ))}
        </div>
      )}

      {activityTab === 'actions' && (
        <>
          {historyError && (
            <div role="alert" style={errorStyle}>
              Não foi possível carregar a atividade detalhada: {historyError}
            </div>
          )}
          {task && <TaskActivityTimeline task={task} records={records} messages={messages} originalTaskInput={originalTaskInput} />}
          {!task && records.length === 0 && <div style={emptyStateStyle}>{emptyText}</div>}
          {task && <TaskRelationChain task={task} relatedTasks={relatedTasks} agencyName={agencyName} onSelectTask={onSelectTask} />}
          {agentFinalReport?.trim() && <AgentFinalReportPanel report={agentFinalReport} />}
        </>
      )}
    </div>
  );
}

const tabListStyle: CSSProperties = {
  display: 'flex',
  gap: 4,
  padding: 4,
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 9,
  background: 'var(--lk-bg-2)',
  width: 'fit-content',
  maxWidth: '100%',
  flexWrap: 'wrap',
};
const tabStyle: CSSProperties = {
  minHeight: 34,
  padding: '0 13px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
};
const attachmentStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  minWidth: 0,
  padding: '9px 11px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};
const activeTabStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  boxShadow: '0 1px 3px color-mix(in oklab, var(--lk-fg) 12%, transparent)',
};
const historyRootStyle: CSSProperties = { display: 'flex', flex: 1, minHeight: 0, height: '100%', flexDirection: 'column', gap: 14 };
const fullTabStyle: CSSProperties = { display: 'flex', flex: 1, minHeight: 420, overflow: 'hidden' };
const fullPanelStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  minHeight: 420,
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 9,
};
const mutedTextStyle: CSSProperties = { color: 'var(--lk-fg-2)', fontSize: 13 };
const emptyStateStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
const commentStyle: CSSProperties = { padding: 12, border: '1px solid var(--lk-border-strong)', borderRadius: 8, background: 'var(--lk-panel)' };
const errorStyle: CSSProperties = {
  padding: '10px 12px',
  border: '1px solid var(--lk-err)',
  borderRadius: 7,
  background: 'var(--lk-err-soft)',
  color: 'var(--lk-err)',
  fontSize: 13,
};
