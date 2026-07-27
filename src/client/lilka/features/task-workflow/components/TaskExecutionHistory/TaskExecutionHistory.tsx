import { type CSSProperties, type ReactNode, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentMsgPartsList } from '@/client/lilka/components/molecules/AgentMsg';
import type { AgentMsgPart } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { StatusChip } from '@/client/lilka/components/molecules/StatusChip';
import { resolveAgentMsgParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import {
  mapStepExecutionStatus,
  type StepExecutionRecord,
  sortStepExecutions,
  type TaskExecutionMessageLike,
} from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export interface TaskExecutionHistoryProps {
  records: StepExecutionRecord[];
  messages?: TaskExecutionMessageLike[];
  emptyText?: string;
  originalTaskInput?: string | null;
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
}: TaskExecutionHistoryProps) {
  const sorted = sortStepExecutions(records);
  const messagesByKey = groupMessagesByStepAndAttempt(messages, sorted);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
            <Icon name="FileText" size="sm" />
            Task Original (Missão)
          </div>
          <div style={{ ...codeBlockStyle, maxHeight: 200, background: 'transparent', border: 0, padding: 0, fontSize: 12 }}>{originalTaskInput}</div>
        </div>
      )}

      {sorted.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12, lineHeight: 1.45 }}>{emptyText}</div>}
      {sorted.map((record, index) => {
        const started = formatDateTime(record.startedAt);
        const completed = formatDateTime(record.completedAt);
        const isFailed = record.status === 'failed';
        const sequenceLabel = `#${index + 1}`;
        const recordKey = `${record.stepId}:${record.attempt ?? 1}`;
        const stepMessages = messagesByKey.get(recordKey) ?? [];
        const hasInput = Boolean(record.input?.trim());
        const hasActivity = stepMessages.some((message) => (resolveTaskMessageParts(message)?.length ?? 0) > 0);
        const errorOutput = isFailed && record.output?.trim() ? record.output.trim() : null;

        return (
          <div
            key={`${record.stepId}:${record.attempt ?? index}`}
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
              <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--lk-fg-4)', fontFamily: 'var(--lk-ff-mono)', flexShrink: 0 }}>{sequenceLabel}</span>
              <StatusChip status={mapStepExecutionStatus(record.status)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{record.stepName}</div>
                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>
                  {record.agentName ?? 'Sem agente'}
                  {record.attempt ? ` · tentativa ${record.attempt}` : ''}
                  {started ? ` · início ${started}` : ''}
                  {completed ? ` · fim ${completed}` : ''}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              {hasInput && (
                <CollapsibleSection title="Input (prompt completo)" defaultOpen>
                  <div style={{ ...codeBlockStyle, minHeight: 80, maxHeight: 320 }}>
                    {(() => {
                      const userMessage = stepMessages.find((m) => (m as { role?: string }).role === 'user');
                      if (userMessage) {
                        const content = userMessage.content;
                        if (typeof content === 'string') return content;
                        if (Array.isArray(content)) {
                          const textPart = content.find((p: unknown) => (p as { type?: string }).type === 'text') as { text?: string } | undefined;
                          if (textPart?.text) return textPart.text;
                        }
                      }
                      return record.input;
                    })()}
                  </div>
                </CollapsibleSection>
              )}

              {hasActivity && <StepActivityFeed messages={stepMessages} />}

              {errorOutput && (
                <div>
                  <div
                    style={{
                      fontSize: 10,
                      color: 'var(--lk-err)',
                      marginBottom: 6,
                      textTransform: 'uppercase',
                      letterSpacing: 0,
                      fontWeight: 600,
                    }}
                  >
                    Erro
                  </div>
                  <div style={{ ...codeBlockStyle, minHeight: 60, maxHeight: 280, color: 'var(--lk-err)' }}>{errorOutput}</div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
