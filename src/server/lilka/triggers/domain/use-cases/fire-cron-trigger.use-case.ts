import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { QueryConversationByIdUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversation-by-id.use-case';
import { HistoryTriggerContract } from '@/server/lilka/memories/domain/contracts/history-trigger.contract';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { BehaviorHookCronService } from '@/server/lilka/system-behaviors/application/services/behavior-hook-cron.service';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import type { UUID } from '@/server/shared/types/uuid';
import { isBehaviorHookCronSubscriber } from '@/shared/helpers/cron-schedule.helper';
import { ConversationResumeContract } from '../contracts/conversation-resume.contract';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope } from '../types/trigger-execution.types';
import { ChangeTriggerStatusUseCase } from './change-trigger-status.use-case';

const DEFAULT_RESUME_PROMPT = 'Continue where you left off.';

type CronTickEvent = {
  subscriberId: string;
  cronExpression: string;
  firedAt?: Date;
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
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly behaviorHookCron?: BehaviorHookCronService,
  ) {}

  async handle(event: CronTickEvent): Promise<void> {
    if (isBehaviorHookCronSubscriber(event.subscriberId)) {
      await this.behaviorHookCron?.handleTick(event);
      return;
    }

    this.logger.info({ subscriberId: event.subscriberId, cronExpression: event.cronExpression }, 'Cron trigger fired');

    const trigger = await this.triggerRepository.findRunnableById(event.subscriberId);
    if (!trigger || trigger.type !== TriggerType.CRON || !trigger.isActive) {
      this.logger.debug({ subscriberId: event.subscriberId }, 'Skipping inactive or missing cron trigger');
      return;
    }
    try {
      await this.triggerScopePolicy.assertRunnable(trigger);
    } catch (error) {
      this.logger.warn({ triggerId: trigger.id, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale cron trigger');
      return;
    }

    if (trigger.historySettingId) {
      await this.moduleRef.get(HistoryTriggerContract, { strict: false }).fire(trigger);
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

    if (trigger.agentId) {
      const [task, taskErr] = await this.taskExecution.createAgentTask(trigger.agentId, input, taskContext);
      if (taskErr) {
        this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create agent task for cron trigger');
        if (this.createNotificationUseCase) {
          void this.createNotificationUseCase.execute({
            type: NotificationType.TRIGGER_FAILED,
            title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
            description: taskErr.message,
            metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
          });
        }
        return;
      }
      if (task) this.taskExecution.executeSafely(task.id);
      return;
    }

    if (!trigger.agencyId) return;

    const agency = await this.agencies?.findOne({ where: { id: trigger.agencyId as never } });
    // Rename-proof: resolve the owning behavior by marker, not by agency name.
    const behaviorKey = (agency?.behaviorKey as SystemBehaviorKey | null | undefined) ?? null;
    if (behaviorKey && this.systemBehaviors) {
      const behavior = await this.systemBehaviors.resolve(behaviorKey, trigger.projectId);
      if (!behavior.enabled) {
        this.logger.info({ triggerId: trigger.id, behaviorKey }, 'Skipping disabled system behavior');
        return;
      }
    }

    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, taskContext);
    if (taskErr) {
      this.logger.error({ triggerId: trigger.id, error: taskErr.message }, 'Failed to create task for cron trigger');
      if (this.createNotificationUseCase) {
        void this.createNotificationUseCase.execute({
          type: NotificationType.TRIGGER_FAILED,
          title: `Trigger falhou: ${trigger.name ?? 'Cron trigger'}`,
          description: taskErr.message,
          metadata: { triggerId: trigger.id, cronExpression: event.cronExpression },
        });
      }
      return;
    }

    if (task) {
      this.taskExecution.executeSafely(task.id);
    }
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
    });

    if (resumeErr) {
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

    this.logger.info({ triggerId: trigger.id, conversationId, runId: result?.runId }, 'Scheduled conversation resume from cron trigger');

    if (trigger.runOnce) {
      if (!trigger.projectId) return;
      const changeTriggerStatusUseCase = this.moduleRef.get(ChangeTriggerStatusUseCase, { strict: false });
      await changeTriggerStatusUseCase.execute(trigger.projectId, trigger.id, false);
    }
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
