import { type CSSProperties, type ReactNode, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { StepExecutionRecord, TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import { trpc } from '@/client/lilka/service';
import { TaskActivityTimeline } from './TaskActivityTimeline';

type CommentItem = {
  id: string;
  stepId?: string | null;
  attempt?: number | null;
  type: string;
  authorType: string;
  authorName?: string | null;
  body: string;
  evidence?: Array<{ kind: string; ref: string; label?: string }> | null;
  createdAt: Date | string;
  executionScope?: {
    agencyId: string | null;
    stepVisitId: string | null;
    invocationPath: Array<{
      agencyId: string;
      agencyName: string;
      wrapperStepId: string;
      wrapperStepName: string;
      wrapperVisitId: string;
      wrapperAttempt: number;
    }>;
  } | null;
};

type CommentGroup = {
  key: string;
  agencyName: string;
  wrapperStepName: string;
  wrapperAttempt: number;
  comments: CommentItem[];
  children: CommentGroup[];
};

export function groupSubagencyComments(comments: CommentItem[]): { root: CommentItem[]; groups: CommentGroup[] } {
  const root: CommentItem[] = [];
  const groups: CommentGroup[] = [];
  const insert = (siblings: CommentGroup[], path: NonNullable<CommentItem['executionScope']>['invocationPath'], comment: CommentItem, depth: number): void => {
    const scope = path[depth];
    if (!scope) return;
    let group = siblings.find((candidate) => candidate.key === scope.wrapperVisitId);
    if (!group) {
      group = {
        key: scope.wrapperVisitId,
        agencyName: scope.agencyName,
        wrapperStepName: scope.wrapperStepName,
        wrapperAttempt: scope.wrapperAttempt,
        comments: [],
        children: [],
      };
      siblings.push(group);
    }
    if (depth === path.length - 1) group.comments.push(comment);
    else insert(group.children, path, comment, depth + 1);
  };
  const ordered = [...comments].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  for (const comment of ordered) {
    const path = comment.executionScope?.invocationPath ?? [];
    if (path.length === 0) root.push(comment);
    else insert(groups, path, comment, 0);
  }
  return { root, groups };
}

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  emptyText?: string;
  originalTaskInput?: string | null;
  task?: TaskLike | null;
  relatedTasks?: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
  historyError?: string | null;
  liveExecution?: ReactNode;
  /** When omitted, resolved from the task project via queryProjectById. */
}

type ActivityTab = 'live' | 'comments' | 'actions';
const tabLabels: Record<ActivityTab, string> = {
  live: 'Execução em tempo real',
  comments: 'Comentários',
  actions: 'Ações dos agentes',
};

export function TaskExecutionHistory({
  records,
  messages = [],
  emptyText = 'Nenhum passo registrado para esta execução ainda.',
  originalTaskInput,
  task,
  relatedTasks = [],
  agencyName,
  onSelectTask,
  historyError,
  liveExecution,
}: TaskExecutionHistoryProps) {
  const [activityTab, setActivityTab] = useState<ActivityTab>('comments');
  const commentsQuery = trpc.taskRouter.queryTaskComments.useInfiniteQuery(
    { taskId: task?.id ?? '', limit: 50 },
    { enabled: Boolean(task?.id), staleTime: 5_000, getNextPageParam: (page) => page.nextCursor ?? undefined },
  );
  const comments = (commentsQuery.data?.pages.flatMap((page) => page.comments) ?? []).filter((comment) => comment.authorType === 'agent') as CommentItem[];
  const groupedComments = groupSubagencyComments(comments);
  const tabs: ActivityTab[] = ['comments', 'live', 'actions'];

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
          {!commentsQuery.isLoading && (task.attachments?.length ?? 0) === 0 && comments.length === 0 && (
            <div style={emptyStateStyle}>Nenhum comentário dos agentes ainda.</div>
          )}
          {groupedComments.root.map((comment) => (
            <CommentCard key={comment.id} comment={comment} records={records} />
          ))}
          {groupedComments.groups.map((group) => (
            <SubagencyCommentGroup key={group.key} group={group} records={records} />
          ))}
          {commentsQuery.hasNextPage && (
            <>
              <div style={mutedTextStyle}>Há comentários anteriores; os agrupamentos exibidos ainda são parciais.</div>
              <button type="button" onClick={() => void commentsQuery.fetchNextPage()} disabled={commentsQuery.isFetchingNextPage} style={loadMoreStyle}>
                {commentsQuery.isFetchingNextPage ? 'Carregando…' : 'Carregar comentários anteriores'}
              </button>
            </>
          )}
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
        </>
      )}
    </div>
  );
}

function CommentCard({ comment, records }: { comment: CommentItem; records: StepExecutionRecord[] }) {
  const execution = records.find(
    (record) =>
      record.stepId === comment.stepId &&
      (record.attempt ?? 1) === (comment.attempt ?? 1) &&
      (!comment.executionScope?.stepVisitId || record.visitId === comment.executionScope.stepVisitId),
  );
  return (
    <article style={commentStyle}>
      <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
        {execution?.stepName ? `${execution.stepName} · ` : ''}Tentativa {comment.attempt ?? execution?.attempt ?? 1} · {comment.authorName ?? 'Agente'} ·{' '}
        {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(comment.createdAt))}
      </div>
      <div style={{ marginTop: 4, fontSize: 10.5, color: 'var(--lk-fg-3)', textTransform: 'uppercase' }}>{comment.type}</div>
      <div style={{ marginTop: 6, fontSize: 13.5, lineHeight: 1.55, color: 'var(--lk-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {comment.body}
      </div>
      {comment.evidence?.length ? (
        <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
          Evidências: {comment.evidence.map((item) => item.label ?? `${item.kind}: ${item.ref}`).join(' · ')}
        </div>
      ) : null}
    </article>
  );
}

function SubagencyCommentGroup({ group, records }: { group: CommentGroup; records: StepExecutionRecord[] }) {
  const byStep = new Map<string, CommentItem[]>();
  for (const comment of group.comments) {
    const key = `${comment.stepId ?? 'unknown'}:${comment.attempt ?? 1}:${comment.executionScope?.stepVisitId ?? ''}`;
    byStep.set(key, [...(byStep.get(key) ?? []), comment]);
  }
  return (
    <section style={subagencyGroupStyle}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--lk-fg)' }}>Subagência · {group.agencyName}</div>
      <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--lk-fg-3)' }}>
        {group.wrapperStepName} · Tentativa {group.wrapperAttempt}
      </div>
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        {[...byStep.values()].map((stepComments) => (
          <div key={`${stepComments[0]?.stepId}-${stepComments[0]?.attempt}-${stepComments[0]?.executionScope?.stepVisitId}`} style={subagencyStepStyle}>
            {stepComments.map((comment) => (
              <CommentCard key={comment.id} comment={comment} records={records} />
            ))}
          </div>
        ))}
        {group.children.map((child) => (
          <SubagencyCommentGroup key={child.key} group={child} records={records} />
        ))}
      </div>
    </section>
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
const mutedTextStyle: CSSProperties = { color: 'var(--lk-fg-2)', fontSize: 13 };
const emptyStateStyle: CSSProperties = { padding: 16, border: '1px solid var(--lk-border-strong)', borderRadius: 8, color: 'var(--lk-fg-2)', fontSize: 13 };
const commentStyle: CSSProperties = { padding: 12, border: '1px solid var(--lk-border-strong)', borderRadius: 8, background: 'var(--lk-panel)' };
const subagencyGroupStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-accent)',
  borderRadius: 9,
  background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-panel))',
};
const subagencyStepStyle: CSSProperties = { display: 'grid', gap: 6, paddingLeft: 10, borderLeft: '2px solid var(--lk-border-strong)' };
const loadMoreStyle: CSSProperties = {
  alignSelf: 'flex-start',
  minHeight: 32,
  padding: '0 11px',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 7,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  cursor: 'pointer',
};
const errorStyle: CSSProperties = {
  padding: '10px 12px',
  border: '1px solid var(--lk-err)',
  borderRadius: 7,
  background: 'var(--lk-err-soft)',
  color: 'var(--lk-err)',
  fontSize: 13,
};
