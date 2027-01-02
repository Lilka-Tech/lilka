import { randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { HistoryTriggerContract } from '@/server/lilka/memories/domain/contracts/history-trigger.contract';
import { StableAgentLifecycle } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationResumeContract } from '../contracts/conversation-resume.contract';
import { EvalTriggerDispatchRegistry } from '../contracts/eval-trigger-dispatch.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import type { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope, type TriggeredTaskContext } from '../types/trigger-execution.types';
import { ChangeTriggerStatusUseCase } from './change-trigger-status.use-case';

const DEFAULT_RESUME_PROMPT = 'Continue where you left off.';

type CronTickEvent = {
  subscriberId: string;
  cronExpression: string;
  firedAt?: Date;
  attemptId?: string;
};

@Injectable()
export class FireCronTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireCronTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly conversationResume: ConversationResumeContract,
    private readonly queryConversationByIdUseCase: QueryConversationByIdUseCase,
    private readonly moduleRef: ModuleRef,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() private readonly createNotificationUseCase?: CreateNotificationUseCase,
    @InjectRepository(AgencyEntity) private readonly agencies?: Repository<AgencyEntity>,
    @Optional() private readonly lifecycle?: StableAgentLifecycle,
    @Optional() private readonly evalTriggerDispatch?: EvalTriggerDispatchRegistry,
  ) {}

  async handle(input: CronTickEvent): Promise<void> {
    const trigger = await this.triggerRepository.findRunnableById(input.subscriberId);
    if (!trigger || trigger.type !== TriggerType.CRON || !trigger.isActive) return;
    const event = { ...input, attemptId: randomUUID() };
    await this.triggerRepository.beginAttempt?.(event.attemptId, trigger, input.firedAt ?? new Date());
    try {
      await this.handleAttempt(event);
      await this.triggerRepository.finishAttempt?.(event.attemptId, 'completed_without_task');
    } catch (error) {
      await this.triggerRepository.finishAttempt?.(event.attemptId, 'failed', { errorCode: 'SCHEDULE_DISPATCH_FAILED' });
      throw error;
    }
  }

  private async handleAttempt(event: CronTickEvent): Promise<void> {
    this.logger.info({ subscriberId: event.subscriberId, cronExpression: event.cronExpression }, 'Cron trigger fired');

    const trigger = await this.findRunnable(event.subscriberId, event.attemptId);
    if (!trigger) return;
    if (trigger.runOnce && trigger.projectId) {
      // At-most-once attempt: a crash after the claim may lose a wake-up, but never resends a completed prompt.
      if (!(await this.triggerRepository.claimOneShot(trigger.projectId, trigger.id))) {
        if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'skipped_already_claimed');
        return;
      }
      await this.moduleRef.get(ChangeTriggerStatusUseCase, { strict: false }).execute(trigger.projectId, trigger.id, false);
    }

    if (trigger.historySettingId) {
      await this.runScheduledLifecycle(trigger, () => this.moduleRef.get(HistoryTriggerContract, { strict: false }).fire(trigger));
      return;
    }

    if (trigger.targetKind === 'eval' && trigger.projectId) {
      await this.evalTriggerDispatch?.dispatch({ trigger, projectId: trigger.projectId, context: { firedAt: event.firedAt } });
      return;
    }

    if (trigger.conversationId) {
      await this.handleConversationResume(trigger, event);
      return;
    }

    const input = `Cron trigger fired: ${event.cronExpression}`;
    if (!trigger.projectId) {
      const message = 'Cron trigger is missing a project context';
      this.logger.warn({ triggerId: trigger.id }, message);
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
          description: message,
          metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
        });
      }
      return;
    }
    const taskContext = {
      projectId: trigger.projectId,
      triggerExecution: createTriggerExecutionEnvelope({
        triggerId: trigger.id,
        type: trigger.type,
        projectId: trigger.projectId,
        firedAt: event.firedAt,
      }),
    };

    await this.runScheduledLifecycle(
      trigger,
      async () => {
        await this.dispatchTask(trigger, input, taskContext, event);
      },
      taskContext.triggerExecution.id,
    );
  }

  private async findRunnable(subscriberId: string, attemptId?: string): Promise<TriggerEntity | null> {
    const trigger = await this.triggerRepository.findRunnableById(subscriberId);
    if (!trigger || trigger.type !== TriggerType.CRON || !trigger.isActive) {
      this.logger.debug({ subscriberId }, 'Skipping inactive or missing cron trigger');
      return null;
    }
    try {
      await this.triggerScopePolicy.assertRunnable(trigger);
      return trigger;
    } catch (error) {
      if (attemptId) await this.triggerRepository.finishAttempt?.(attemptId, 'failed', { errorCode: 'TRIGGER_TARGET_OUT_OF_SCOPE' });
      this.logger.warn({ triggerId: trigger.id, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale cron trigger');
      return null;
    }
  }

  private async runScheduledLifecycle(
    trigger: { id: string; projectId: string | null; agentId: string | null; agencyId: string | null },
    dispatch: () => Promise<void>,
    operationId: string = randomUUID(),
  ): Promise<void> {
    if (!this.lifecycle) throw new Error('Scheduled Hook lifecycle is unavailable');
    await this.lifecycle.execute(
      {
        boundary: 'run',
        operationId,
        runId: operationId,
        planRevision: 0,
        projectId: trigger.projectId ?? undefined,
        agentId: trigger.agentId ?? undefined,
        operationKind: 'scheduled-automation',
        trigger: 'schedule',
        triggerId: trigger.id,
      },
      dispatch,
    );
  }

  private async dispatchTask(
    trigger: { id: string; projectId: string | null; name: string | null; agentId: string | null; agencyId: string | null },
    input: string,
    taskContext: TriggeredTaskContext,
    event: CronTickEvent,
  ): Promise<void> {
    const { agentId, agencyId } = trigger;
    if (!agentId && !agencyId) return;
    if (!agentId && agencyId) await this.agencies?.findOne({ where: { id: agencyId as never } });
    const [task, taskErr] = agentId
      ? await this.taskExecution.createAgentTask(agentId, input, taskContext)
      : await this.taskExecution.createAgencyTask(agencyId as string, input, taskContext);
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create task for cron trigger');
      if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'failed', { errorCode: 'TASK_CREATION_FAILED' });
      this.notifyTaskFailure(trigger, event, taskErr.message);
      return;
    }
    if (task) {
      if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'dispatched', { taskId: task.id });
      this.taskExecution.executeSafely(task.id);
    }
  }

  private notifyTaskFailure(trigger: { id: string; name: string | null }, event: CronTickEvent, message: string): void {
    if (!this.createNotificationUseCase) return;
    void this.createNotificationUseCase.execute({
      type: NotificationType.TRIGGER_FAILED,
      title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
      description: message,
      metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
    });
  }

  private async handleConversationResume(
    trigger: {
      id: string;
      projectId: string | null;
      name: string | null;
      conversationId: string | null;
      resumePrompt: string | null;
      agentId: string | null;
      runOnce: boolean;
      cronExpression: string | null;
    },
    event: CronTickEvent,
  ): Promise<void> {
    const conversationId = trigger.conversationId;
    if (!conversationId) return;

    const agentId = await this.resolveAgentId(conversationId, trigger.agentId);
    if (!agentId) {
      if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'failed', { errorCode: 'CONVERSATION_AGENT_UNAVAILABLE' });
      const message = `Could not resolve agent for conversation ${conversationId}`;
      this.logger.error({ triggerId: trigger.id, conversationId }, message);
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Sleep trigger'}`,
          description: message,
          metadata: { triggerId: trigger.id, conversationId, cronExpression: event.cronExpression },
        });
      }
      return;
    }

    const resumePrompt = trigger.resumePrompt?.trim() || DEFAULT_RESUME_PROMPT;
    const [result, resumeErr] = await this.conversationResume.start({
      conversationId,
      agentId,
      userPrompt: resumePrompt,
      lifecycleTrigger: 'schedule',
    });

    if (resumeErr) {
      if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'failed', { errorCode: 'CONVERSATION_RESUME_FAILED' });
      this.logger.error({ triggerId: trigger.id, conversationId, error: resumeErr.message }, 'Failed to resume conversation from cron trigger');
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Sleep trigger'}`,
          description: resumeErr.message,
          metadata: { triggerId: trigger.id, conversationId, cronExpression: event.cronExpression },
        });
      }
      return;
    }

    if (event.attemptId) await this.triggerRepository.finishAttempt?.(event.attemptId, 'resumed', { runId: result?.runId });
    this.logger.info({ triggerId: trigger.id, conversationId, runId: result?.runId }, 'Scheduled conversation resume from cron trigger');
  }

  private async resolveAgentId(conversationId: string, triggerAgentId: string | null): Promise<string | null> {
    if (triggerAgentId) return triggerAgentId;

    const conversation = await this.queryConversationByIdUseCase.execute(conversationId as UUID);
    if (!conversation) return null;
    if (conversation.kind === ConversationKind.AGENT && conversation.targetId) {
      return conversation.targetId;
    }
    return null;
  }
}
