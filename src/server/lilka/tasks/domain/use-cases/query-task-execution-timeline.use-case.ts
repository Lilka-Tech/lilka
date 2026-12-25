import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { MessageQueryContract } from '../contracts/message-query.contract';
import type { TaskExecutionEvent, TaskExecutionMessage } from '../dtos/task-execution.dto';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { StepExecutionRecord } from '../types/task.types';

@Injectable()
export class QueryTaskExecutionTimelineUseCase {
  constructor(
    @InjectPinoLogger(QueryTaskExecutionTimelineUseCase.name)
    private readonly logger: PinoLogger,
    private readonly taskRepository: TaskRepository,
    private readonly messageQuery: MessageQueryContract,
  ) {}

  async execute(
    taskId: string,
    presentationOnly = false,
  ): Promise<{ task: TaskEntity; messages: TaskExecutionMessage[]; events: TaskExecutionEvent[]; isLive: boolean } | null> {
    this.logger.debug(`input=${JSON.stringify({ taskId })}`);
    const task = presentationOnly ? await this.taskRepository.findMetadataById(taskId) : await this.taskRepository.findById(taskId);
    if (!task) {
      this.logger.debug(`completed=${JSON.stringify({ found: false })}`);
      return null;
    }
    const messages = presentationOnly ? [] : await this.messageQuery.queryTaskHistory(taskId);
    const events = this.rebuildEvents(task);
    const result = {
      task,
      messages,
      events,
      isLive: task.status === TaskStatus.RUNNING || task.status === TaskStatus.PENDING || task.status === TaskStatus.WAITING_HUMAN,
    };
    this.logger.debug(`completed=${JSON.stringify({ found: true, messages: messages.length, events: events.length })}`);
    return result;
  }

  private rebuildEvents(task: TaskEntity): TaskExecutionEvent[] {
    const events: Array<Omit<TaskExecutionEvent, 'sequence'>> = [];
    const records = this.sortStepExecutions(task.stepExecutions ?? []);
    for (const record of records) {
      events.push(this.stepStartedEvent(task.id, record));

      if (record.status === 'waiting_human') events.push(this.stepWaitingHumanEvent(task.id, record));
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
        createdAt: (task.updatedAt ?? task.createdAt).toISOString(),
      });
    }

    return events.sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)).map((event, index) => ({ ...event, sequence: index + 1 }));
  }

  private sortStepExecutions(records: StepExecutionRecord[]): StepExecutionRecord[] {
    const indexed = records.map((record, idx) => ({ record, idx }));
    return indexed
      .sort((left, right) => {
        const leftDate = Date.parse(left.record.startedAt ?? left.record.completedAt ?? '');
        const rightDate = Date.parse(right.record.startedAt ?? right.record.completedAt ?? '');
        if (Number.isFinite(leftDate) && Number.isFinite(rightDate) && leftDate !== rightDate) return leftDate - rightDate;
        // Preserve original array order (insertion order = execution order)
        return left.idx - right.idx;
      })
      .map(({ record }) => record);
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

  private stepWaitingHumanEvent(taskId: string, record: StepExecutionRecord): Omit<TaskExecutionEvent, 'sequence'> {
    return {
      id: `step-${taskId}-${record.stepId}-${record.attempt ?? 1}-waiting-human`,
      taskId,
      stepId: record.stepId,
      stepName: record.stepName,
      agentName: record.agentName ?? 'Human Reviewer',
      source: 'step',
      kind: 'step.waiting_human',
      type: 'step-waiting-human',
      attempt: record.attempt,
      createdAt: record.startedAt ?? new Date().toISOString(),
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
}
