import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableHistoryProjectionService } from './portable-history-projection.service';

@Injectable()
export class PortableSnapshotHistoryProjector {
  constructor(private readonly projection: PortableHistoryProjectionService) {}

  async project(portableRoot: string, snapshot: ProjectSnapshot): Promise<{ conversations: number; tasks: number; records: number }> {
    let records = 0;
    for (const conversation of snapshot.conversations.items) {
      const conversationId = this.id(conversation.ref);
      const createdAt = conversation.messages[0]?.createdAt ?? conversation.updatedAt;
      await this.projection.writeConversation(portableRoot, {
        id: conversationId,
        title: conversation.title,
        kind: conversation.kind,
        summary: null,
        surface: conversation.surface,
        targetRef: conversation.targetRef,
        archived: false,
        createdAt,
        updatedAt: conversation.updatedAt,
      });
      for (const [index, message] of conversation.messages.entries()) {
        await this.projection.appendMessage(portableRoot, conversationId, {
          id: this.uuid(message.ref),
          aggregateGeneration: 1,
          sequence: index + 1,
          occurredAt: this.timestamp(message.createdAt),
          author: {
            kind: message.role === 'assistant' ? 'assistant' : message.role === 'system' ? 'system' : message.role === 'tool' ? 'tool' : 'user',
            ref: message.authorId ?? undefined,
            name: message.authorName ?? undefined,
          },
          payload: {
            role: message.role,
            content: this.visibleParts(message.content),
            input: message.input,
            output: message.output,
            streamParts: this.visibleParts(message.streamParts),
          },
        });
        records += 1;
      }
      const traces = snapshot.tasks.traces.filter((trace) => trace.conversationRef === conversation.ref);
      const events = traces
        .flatMap((trace) =>
          (trace.content ?? []).map((event, index) => ({
            id: this.uuid(`${trace.ref}:${event.sequence ?? index}:${event.occurredAt}`),
            occurredAt: event.occurredAt,
            payload: {
              traceRef: trace.ref,
              eventType: event.type,
              status: event.status,
              toolCallId: event.toolCallId,
              summary: event.payload,
            },
          })),
        )
        .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id));
      for (const [index, event] of events.entries()) {
        await this.projection.appendConversationTrace(portableRoot, conversationId, {
          id: event.id,
          aggregateGeneration: 1,
          sequence: index + 1,
          occurredAt: this.timestamp(event.occurredAt),
          author: { kind: 'system' },
          payload: event.payload,
        });
        records += 1;
      }
    }

    let tasks = 0;
    for (const task of snapshot.tasks.items) {
      if (!task.agencyRef) continue;
      tasks += 1;
      const taskId = this.id(task.ref);
      const agencyRef = this.id(task.agencyRef);
      await this.projection.writeTerminalTask(portableRoot, {
        id: taskId,
        agencyRef,
        agencyVersionRef: task.agencyRef,
        request: task.input ?? '',
        status: task.status,
        startedAt: task.createdAt,
        finishedAt: task.updatedAt,
        resultSummary: task.output,
        conversationRef: snapshot.conversations.items.find((conversation) => conversation.targetRef === task.agencyRef)?.ref,
        outputRefs: task.traceRef ? [task.traceRef] : [],
      });
      const events = [
        {
          kind: 'task-event' as const,
          id: this.uuid(`${task.ref}:terminal`),
          occurredAt: task.updatedAt,
          author: { kind: 'system' as const },
          payload: { status: task.status, traceRef: task.traceRef },
        },
        ...snapshot.tasks.comments
          .filter((comment) => comment.taskRef === task.ref)
          .map((comment) => ({
            kind: 'task-comment' as const,
            id: this.uuid(comment.ref),
            occurredAt: comment.createdAt,
            author: {
              kind: comment.authorType === 'agent' ? ('agent' as const) : ('user' as const),
              name: comment.authorName ?? undefined,
            },
            payload: {
              body: comment.body,
              stepRef: comment.stepRef,
              attempt: comment.attempt,
              evidence: comment.evidence,
            },
          })),
        ...snapshot.tasks.traces
          .filter((trace) => trace.taskRef === task.ref)
          .flatMap((trace) =>
            (trace.content ?? []).map((event, index) => ({
              kind: 'trace' as const,
              id: this.uuid(`${trace.ref}:${event.sequence ?? index}:${event.occurredAt}`),
              occurredAt: event.occurredAt,
              author: { kind: 'system' as const },
              payload: {
                traceRef: trace.ref,
                eventType: event.type,
                status: event.status,
                toolCallId: event.toolCallId,
                summary: event.payload,
              },
            })),
          ),
      ].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id));
      for (const [index, event] of events.entries()) {
        await this.projection.appendTaskEvent(portableRoot, agencyRef, taskId, event.kind, {
          id: event.id,
          aggregateGeneration: 1,
          sequence: index + 1,
          occurredAt: this.timestamp(event.occurredAt),
          author: event.author,
          payload: event.payload,
        });
        records += 1;
      }
    }
    return {
      conversations: snapshot.conversations.items.length,
      tasks,
      records,
    };
  }

  private id(ref: string): string {
    return ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref;
  }

  private uuid(source: string): string {
    const raw = this.id(source);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)) return raw;
    const hash = createHash('sha256').update(source).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  }

  private timestamp(value: string): string {
    return new Date(value).toISOString();
  }

  private visibleParts(value: unknown): unknown {
    if (!Array.isArray(value)) return value;
    return value.filter((part) => {
      if (!part || typeof part !== 'object') return false;
      return !/(?:reasoning|thinking|provider|raw|authorization)/i.test(String((part as Record<string, unknown>).type ?? ''));
    });
  }
}
