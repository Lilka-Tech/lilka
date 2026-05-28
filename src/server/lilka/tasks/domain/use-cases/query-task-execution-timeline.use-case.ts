import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { MessageQueryContract } from '../contracts/message-query.contract';
import type { TaskExecutionEvent, TaskExecutionMessage } from '../dtos/task-execution.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { StepExecutionRecord } from '../types/task.types';

@Injectable()
export class QueryTaskExecutionTimelineUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly taskRepository: TaskRepository,
    private readonly messageQuery: MessageQueryContract,
  ) {}

  async execute(taskId: string): Promise<{ task: TaskEntity; messages: TaskExecutionMessage[]; events: TaskExecutionEvent[]; isLive: boolean } | null> {
    this.logger.info(`input=${JSON.stringify({ taskId })}`);
    const task = await this.taskRepository.findById(taskId);
    if (!task) {
      this.logger.info(`completed=${JSON.stringify({ found: false })}`);
      return null;
    }
    const messages = await this.messageQuery.queryTaskHistory(taskId);
    const events = this.rebuildEvents(task, messages);
    const result = {
      task,
      messages,
      events,
      isLive: task.status === TaskStatus.RUNNING || task.status === TaskStatus.PENDING,
    };
    this.logger.info(`completed=${JSON.stringify({ found: true, messages: messages.length, events: events.length })}`);
    return result;
  }

  private rebuildEvents(task: TaskEntity, messages: TaskExecutionMessage[]): TaskExecutionEvent[] {
    const events: Array<Omit<TaskExecutionEvent, 'sequence'>> = [];
    const records = this.sortStepExecutions(task.stepExecutions ?? []);
    const recordsByStep = new Map<string, StepExecutionRecord[]>();
    for (const record of records) recordsByStep.set(record.stepId, [...(recordsByStep.get(record.stepId) ?? []), record]);

    for (const record of records) {
      events.push(this.stepStartedEvent(task.id, record));

      for (const message of this.messagesForRecord(record, recordsByStep.get(record.stepId) ?? [], messages)) {
        events.push(...this.messageEvents(task.id, record, message));
      }

      if (record.status === 'completed') events.push(this.stepCompletedEvent(task.id, record));
      if (record.status === 'failed') events.push(this.stepFailedEvent(task.id, record));
    }

    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.FAILED || task.status === TaskStatus.CANCELLED) {
      events.push({
        id: `task-${task.id}-${task.status}`,
        taskId: task.id,
        source: 'task',
        kind: `task.${task.status}`,
        type: task.status === TaskStatus.FAILED ? 'error' : 'done',
        status: task.status,
        error: task.status === TaskStatus.FAILED ? this.taskError(task) : undefined,
        task,
        createdAt: (task.updatedAt ?? task.createdAt).toISOString(),
      });
    }

    return events.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)).map((event, index) => ({ ...event, sequence: index + 1 }));
  }

  private sortStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
    return [...records].sort((left, right) => {
      const leftDate = Date.parse(left.startedAt ?? left.completedAt ?? '');
      const rightDate = Date.parse(right.startedAt ?? right.completedAt ?? '');
      if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return leftDate - rightDate;
      return (left.attempt ?? 1) - (right.attempt ?? 1);
    });
  }

  private messagesForRecord(record: StepExecutionRecord, siblingRecords: StepExecutionRecord[], messages: TaskExecutionMessage[]): TaskExecutionMessage[] {
    const stepMessages = messages.filter((message) => message.stepId === record.stepId);
    if (siblingRecords.length <= 1) return stepMessages;

    const startedAt = Date.parse(record.startedAt ?? '');
    const completedAt = Date.parse(record.completedAt ?? '');
    const nextStartedAt = this.nextStartedAt(record, siblingRecords);
    const upperBound = Number.isFinite(completedAt) ? completedAt : nextStartedAt;
    if (!Number.isFinite(startedAt)) return [];

    return stepMessages.filter((message) => {
      const messageTime = message.createdAt.getTime();
      return messageTime >= startedAt && (!Number.isFinite(upperBound) || messageTime < upperBound);
    });
  }

  private nextStartedAt(record: StepExecutionRecord, siblingRecords: StepExecutionRecord[]): number {
    const startedAt = Date.parse(record.startedAt ?? '');
    if (!Number.isFinite(startedAt)) return Number.NaN;

    const next = siblingRecords
      .map((sibling) => Date.parse(sibling.startedAt ?? ''))
      .filter((value) => Number.isFinite(value) && value > startedAt)
      .sort((left, right) => left - right)[0];

    return next ?? Number.NaN;
  }

  private taskError(task: TaskEntity): string {
    const failedRecord = [...(task.stepExecutions ?? [])].reverse().find((record) => record.status === 'failed');
    return failedRecord?.output ?? task.output ?? 'Task execution failed';
  }

  private stepStartedEvent(taskId: string, record: StepExecutionRecord): Omit<TaskExecutionEvent, 'sequence'> {
    return {
      id: `step-${taskId}-${record.stepId}-${record.attempt ?? 1}-started`,
      taskId,
      stepId: record.stepId,
      stepName: record.stepName,
      agentName: record.agentName ?? undefined,
      source: 'step',
      kind: 'step.started',
      type: 'step-start',
      attempt: record.attempt,
      createdAt: record.startedAt ?? record.completedAt ?? new Date().toISOString(),
    };
  }

  private stepCompletedEvent(taskId: string, record: StepExecutionRecord): Omit<TaskExecutionEvent, 'sequence'> {
    return {
      id: `step-${taskId}-${record.stepId}-${record.attempt ?? 1}-completed`,
      taskId,
      stepId: record.stepId,
      stepName: record.stepName,
      agentName: record.agentName ?? undefined,
      source: 'step',
      kind: 'step.completed',
      type: 'step-done',
      output: record.output ?? undefined,
      attempt: record.attempt,
      createdAt: record.completedAt ?? record.startedAt ?? new Date().toISOString(),
    };
  }

  private stepFailedEvent(taskId: string, record: StepExecutionRecord): Omit<TaskExecutionEvent, 'sequence'> {
    return {
      id: `step-${taskId}-${record.stepId}-${record.attempt ?? 1}-failed`,
      taskId,
      stepId: record.stepId,
      stepName: record.stepName,
      agentName: record.agentName ?? undefined,
      source: 'step',
      kind: 'step.failed',
      type: 'error',
      error: record.output ?? 'Step failed',
      attempt: record.attempt,
      createdAt: record.completedAt ?? record.startedAt ?? new Date().toISOString(),
    };
  }

  private messageEvents(taskId: string, record: StepExecutionRecord, message: TaskExecutionMessage): Array<Omit<TaskExecutionEvent, 'sequence'>> {
    return (message.streamParts ?? []).flatMap((part, index) => {
      const source = part as Record<string, unknown>;
      const type = typeof source.type === 'string' ? source.type : 'stream-event';
      if (type === 'finish' || type === 'finish-step') return [];
      return [
        {
          id: `message-${message.id}-${index}`,
          taskId,
          stepId: record.stepId,
          stepName: record.stepName,
          agentName: record.agentName ?? undefined,
          source: 'message' as const,
          kind: this.messageEventKind(type),
          type,
          text: this.textValue(source),
          textDelta: this.textValue(source),
          delta: this.textValue(source),
          toolName: typeof source.toolName === 'string' ? source.toolName : undefined,
          input: source.input,
          args: source.input ?? source.args,
          output: source.output,
          result: source.output ?? source.result,
          error: typeof source.error === 'string' ? source.error : undefined,
          messageId: message.id,
          createdAt: message.createdAt.toISOString(),
        },
      ];
    });
  }

  private messageEventKind(type: string): string {
    if (type === 'text-delta') return 'step.message.delta';
    if (type === 'reasoning-delta') return 'step.message.reasoning';
    if (type === 'tool-call') return 'step.tool.call';
    if (type === 'tool-result') return 'step.tool.result';
    if (type === 'tool-error' || type === 'error') return 'step.message.error';
    return `step.message.${type}`;
  }

  private textValue(source: Record<string, unknown>): string | undefined {
    const value = source.text ?? source.textDelta ?? source.delta;
    return typeof value === 'string' ? value : undefined;
  }
}
