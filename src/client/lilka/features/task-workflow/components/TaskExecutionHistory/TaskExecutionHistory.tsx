import { type CSSProperties, type ReactNode, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import {
  groupStepExecutionVisits,
  mapStepExecutionStatus,
  type StepExecutionRecord,
  sortStepExecutions,
  type TaskExecutionMessageLike,
  type TaskLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { ConversationDebugger } from '@/client/lilka/features/conversation-debugger';
import { AgentFinalReportPanel } from '@/client/lilka/features/task-workflow/components/AgentFinalReportPanel';
import { TaskRelationChain } from '@/client/lilka/features/task-workflow/components/TaskRelationChain';
import { trpc } from '@/client/lilka/service';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  emptyText?: string;
  originalTaskInput?: string | null;
  agentFinalReport?: string | null;
  worktreeBranch?: string | null;
  worktreeHeadSha?: string | null;
  worktreePersistedAt?: string | Date | null;
  worktreeCompletionAction?: 'none' | 'merge_local' | 'open_pr' | null;
  useWorktree?: boolean;
  task?: TaskLike | null;
  relatedTasks?: TaskLike[];
  agencyName?: string;
  onSelectTask?: (taskId: string) => void;
}

const codeBlockStyle: CSSProperties = {
  minWidth: 0,
  overflow: 'auto',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11.5,
  lineHeight: 1.55,
  color: 'var(--lk-fg-2)',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
};

function formatDateTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function resolveTaskMessageParts(message: TaskExecutionMessageLike): AgentMsgPart[] | undefined {
  return resolveAgentMsgParts({
    streamParts: message.streamParts ?? undefined,
    parts: undefined,
    content: message.content,
    role: 'assistant',
    id: 'task-message',
    createdAt: new Date(),
  } as ConversationResponse['messages'][number]);
}

function groupMessagesByStepAndAttempt(messages: TaskExecutionMessageLike[], records: StepExecutionRecord[]): Map<string, TaskExecutionMessageLike[]> {
  // Build time windows for each step execution record (stepId:attempt)
  const windows: Array<{ key: string; stepId: string; start: number; end: number }> = [];
  for (const record of records) {
    const start = record.startedAt ? new Date(record.startedAt).getTime() : 0;
    const end = record.completedAt ? new Date(record.completedAt).getTime() : Number.MAX_SAFE_INTEGER;
    windows.push({ key: `${record.stepId}:${record.attempt ?? 1}`, stepId: record.stepId, start, end });
  }

  const grouped = new Map<string, TaskExecutionMessageLike[]>();
  for (const message of messages) {
    if (!message.stepId) continue;
    const msgTime = message.createdAt ? new Date(message.createdAt).getTime() : 0;

    // Find the best matching window for this message (same stepId, within time range)
    const matchingWindows = windows.filter((w) => w.stepId === message.stepId);
    let bestKey: string | null = null;

    if (matchingWindows.length === 1) {
      bestKey = matchingWindows[0].key;
    } else if (matchingWindows.length > 1) {
      // Find the window whose time range contains this message
      const inRange = matchingWindows.find((w) => msgTime >= w.start && msgTime <= w.end);
      if (inRange) {
        bestKey = inRange.key;
      } else {
        // Fallback: closest start time that is <= msgTime
        const candidates = matchingWindows.filter((w) => w.start <= msgTime).sort((a, b) => b.start - a.start);
        bestKey = candidates[0]?.key ?? matchingWindows[matchingWindows.length - 1].key;
      }
    }

    if (!bestKey) continue;
    const bucket = grouped.get(bestKey) ?? [];
    bucket.push(message);
    grouped.set(bestKey, bucket);
  }

  // Sort messages within each bucket chronologically
  for (const [key, bucket] of grouped) {
    grouped.set(
      key,
      [...bucket].sort((left, right) => {
        const leftTime = left.createdAt ? new Date(left.createdAt).getTime() : 0;
        const rightTime = right.createdAt ? new Date(right.createdAt).getTime() : 0;
        return leftTime - rightTime;
      }),
    );
  }
  return grouped;
}

const toggleButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 0',
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 10,
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: 0,
  cursor: 'pointer',
  textAlign: 'left',
};

function CollapsibleSection({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div>
      <button type="button" style={toggleButtonStyle} onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s', flexShrink: 0 }} />
        {title}
      </button>
      {open && <div style={{ marginTop: 4 }}>{children}</div>}
    </div>
  );
}

function StepActivityFeed({ messages }: { messages: TaskExecutionMessageLike[] }) {
  const assistantMessages = messages.filter((message) => (message as { role?: string }).role === 'assistant');
  const blocks = assistantMessages.flatMap((message) => {
    const parts = resolveTaskMessageParts(message);
    if (!parts?.length) return [];
    return [{ messageId: message.id ?? `${message.stepId}-activity`, parts }];
  });

  if (blocks.length === 0) return null;

  return (
    <CollapsibleSection title="Atividade do agente" defaultOpen>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {blocks.map((block) => (
          <div
            key={block.messageId}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 10,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              background: 'var(--lk-panel)',
            }}
          >
            <AgentMsgPartsList parts={block.parts} compact />
          </div>
        ))}
      </div>
    </CollapsibleSection>
  );
}

export function TaskExecutionHistory({
  records,
  messages = [],
  emptyText = 'Nenhum passo registrado para esta execução ainda.',
  originalTaskInput,
  agentFinalReport,
  worktreeBranch,
  worktreeHeadSha,
  worktreePersistedAt,
  worktreeCompletionAction,
  useWorktree,
  task,
  relatedTasks = [],
  agencyName,
  onSelectTask,
}: TaskExecutionHistoryProps) {
  const sorted = sortStepExecutions(records);
  const visits = groupStepExecutionVisits(sorted);
  const messagesByKey = groupMessagesByStepAndAttempt(messages, sorted);
  const [activityTab, setActivityTab] = useState<'comments' | 'actions'>('comments');
  const [commentBody, setCommentBody] = useState('');
  const [commentType, setCommentType] = useState<'handoff' | 'finding' | 'decision' | 'risk' | 'question' | 'validation' | 'summary'>('finding');
  const commentsQuery = trpc.taskRouter.queryTaskComments.useQuery({ taskId: task?.id ?? '', limit: 50 }, { enabled: Boolean(task?.id), staleTime: 5_000 });
  const postComment = trpc.taskRouter.postTaskComment.useMutation({
    onSuccess: async () => {
      setCommentBody('');
      await commentsQuery.refetch();
    },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {task && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, borderBottom: '1px solid var(--lk-divider)', paddingBottom: 8 }}>
          {(['comments', 'actions'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActivityTab(tab)}
              aria-pressed={activityTab === tab}
              style={{
                minHeight: 28,
                padding: '0 10px',
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: activityTab === tab ? 'var(--lk-fg)' : 'var(--lk-panel)',
                color: activityTab === tab ? 'var(--lk-bg)' : 'var(--lk-fg-2)',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tab === 'comments' ? 'Comentários' : 'Ações dos agentes'}
            </button>
          ))}
          <div style={{ flex: 1 }} />
        </div>
      )}

      {task && activityTab === 'comments' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const body = commentBody.trim();
              if (!body || postComment.isPending) return;
              postComment.mutate({
                taskId: task.id,
                type: commentType,
                body,
              });
            }}
            style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}
          >
            <select
              aria-label="Tipo do comentário"
              value={commentType}
              onChange={(event) => setCommentType(event.target.value as typeof commentType)}
              style={{
                height: 30,
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                padding: '0 8px',
                fontSize: 12,
              }}
            >
              <option value="finding">Descoberta</option>
              <option value="decision">Decisão</option>
              <option value="handoff">Handoff</option>
              <option value="risk">Risco</option>
              <option value="question">Pergunta</option>
              <option value="validation">Validação</option>
              <option value="summary">Resumo</option>
            </select>
            <textarea
              aria-label="Novo comentário"
              value={commentBody}
              onChange={(event) => setCommentBody(event.target.value)}
              placeholder="Adicione contexto útil para os próximos agentes."
              maxLength={8_000}
              style={{
                flex: '1 1 260px',
                minHeight: 64,
                resize: 'vertical',
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                padding: '8px 10px',
                font: 'inherit',
                lineHeight: 1.45,
              }}
            />
            <button
              type="submit"
              disabled={!commentBody.trim() || postComment.isPending}
              style={{
                height: 30,
                padding: '0 10px',
                border: 0,
                borderRadius: 6,
                background: 'var(--lk-fg)',
                color: 'var(--lk-bg)',
                fontSize: 11,
                fontWeight: 600,
                cursor: postComment.isPending ? 'wait' : 'pointer',
                opacity: !commentBody.trim() ? 0.5 : 1,
              }}
            >
              {postComment.isPending ? 'Publicando…' : 'Publicar comentário'}
            </button>
          </form>

          {commentsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando comentários…</div>}
          {!commentsQuery.isLoading && (commentsQuery.data?.comments.length ?? 0) === 0 && (
            <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum comentário ainda. Agentes podem registrar handoffs, decisões e validações aqui.</div>
          )}
          {commentsQuery.data?.comments.map((comment) => (
            <article key={comment.id} style={{ borderTop: '1px solid var(--lk-divider)', paddingTop: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg)' }}>{comment.type}</span>
                <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {comment.authorName ?? (comment.authorType === 'agent' ? 'Agente' : comment.authorType === 'user' ? 'Humano' : 'Sistema')} ·{' '}
                  {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(comment.createdAt))}
                </span>
              </div>
              <div style={{ marginTop: 5, fontSize: 12.5, lineHeight: 1.5, color: 'var(--lk-fg-2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {comment.body}
              </div>
              {(comment.evidence?.length ?? 0) > 0 && (
                <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {comment.evidence?.map((evidence) => (
                    <span
                      key={`${evidence.kind}:${evidence.ref}`}
                      className="lk-mono"
                      style={{ background: 'var(--lk-bg-3)', borderRadius: 999, padding: '2px 7px', fontSize: 10, color: 'var(--lk-fg-3)' }}
                    >
                      {evidence.label ?? `${evidence.kind}: ${evidence.ref}`}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <>
          {task?.projectId && <ConversationDebugger projectId={task.projectId} taskId={task.id} compact />}
          {originalTaskInput && (
            <div
              style={{
                padding: 12,
                border: '1px solid color-mix(in oklab, var(--lk-accent) 30%, var(--lk-border))',
                borderRadius: 8,
                background: 'color-mix(in oklab, var(--lk-accent) 6%, var(--lk-bg-2))',
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: 0.3,
                  color: 'var(--lk-accent)',
                  marginBottom: 8,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Icon name="File" size="sm" />
                Task Original (Missão)
              </div>
              <div style={{ ...codeBlockStyle, maxHeight: 200, background: 'transparent', border: 0, padding: 0, fontSize: 12 }}>{originalTaskInput}</div>
            </div>
          )}

          {task && <TaskRelationChain task={task} relatedTasks={relatedTasks} agencyName={agencyName} onSelectTask={onSelectTask} />}

          {(useWorktree || agentFinalReport?.trim()) && (
            <AgentFinalReportPanel
              taskId={task?.id}
              report={agentFinalReport ?? ''}
              worktreeBranch={worktreeBranch}
              worktreeHeadSha={worktreeHeadSha}
              worktreePersistedAt={worktreePersistedAt}
              worktreeCompletionAction={worktreeCompletionAction}
              emptyWhenMissing={Boolean(useWorktree)}
            />
          )}

          {sorted.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.45 }}>{emptyText}</div>}
          {visits.map((visit, index) => {
            const record = visit.attempts.at(-1);
            if (!record) return null;
            const firstAttempt = visit.attempts[0];
            const started = formatDateTime(record.startedAt);
            const completed = formatDateTime(record.completedAt);
            const isFailed = record.status === 'failed';
            const displayStatus = record.status;
            const sequenceLabel = `#${index + 1}`;

            return (
              <div
                key={`${record.stepId}:visit:${visit.visitId ?? `${firstAttempt?.attempt ?? 'legacy'}:${firstAttempt?.startedAt ?? index}`}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  padding: 12,
                  border: `1px solid ${isFailed ? 'color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))' : 'var(--lk-border)'}`,
                  borderRadius: 8,
                  background: isFailed ? 'color-mix(in oklab, var(--lk-err) 6%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>
                    {sequenceLabel}
                  </span>
                  <StatusChip status={mapStepExecutionStatus(displayStatus)} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.stepName}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
                      {record.agentName ?? 'Sem agente'}
                      {visit.attempts.length > 1 ? ` · ${visit.attempts.length} tentativas` : record.attempt ? ` · tentativa ${record.attempt}` : ''}
                      {started ? ` · início ${started}` : ''}
                      {completed ? ` · fim ${completed}` : ''}
                    </div>
                  </div>
                </div>

                {visit.ambiguousLegacyVisit && (
                  <div style={{ fontSize: 10.5, color: 'var(--lk-warn)' }}>
                    Registro legado sem identidade de visita; repetições consecutivas são exibidas separadamente para não ocultar self-loop ou reexecução real.
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                  <CollapsibleSection title={visit.attempts.length > 1 ? 'Tentativas' : 'Detalhes da tentativa'} defaultOpen>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {visit.attempts.map((attemptRecord, attemptIndex) => {
                        const attemptMessages = messagesByKey.get(`${attemptRecord.stepId}:${attemptRecord.attempt ?? 1}`) ?? [];
                        const hasAttemptActivity = attemptMessages.some((message) => (resolveTaskMessageParts(message)?.length ?? 0) > 0);
                        return (
                          <div
                            key={`${attemptRecord.stepId}:${attemptRecord.attempt ?? attemptIndex}`}
                            style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '9px', border: '1px solid var(--lk-border)', borderRadius: 6 }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontSize: 11, fontWeight: 600 }}>Tentativa {attemptRecord.attempt ?? attemptIndex + 1}</span>
                              <StatusChip status={mapStepExecutionStatus(attemptRecord.status)} />
                              {attemptRecord.status === 'running' && task && ['completed', 'failed', 'cancelled'].includes(task.status) && (
                                <span style={{ fontSize: 10.5, color: 'var(--lk-warn)' }}>
                                  registro inconsistente; a task já foi finalizada, sem evidência causal para reconciliar este status
                                </span>
                              )}
                            </div>
                            {attemptRecord.input?.trim() && <div style={codeBlockStyle}>{attemptRecord.input}</div>}
                            {hasAttemptActivity && <StepActivityFeed messages={attemptMessages} />}
                            {attemptRecord.output?.trim() && (
                              <div style={{ ...codeBlockStyle, color: attemptRecord.status === 'failed' ? 'var(--lk-err)' : 'var(--lk-fg-2)' }}>
                                {attemptRecord.output}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CollapsibleSection>
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
