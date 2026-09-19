import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { TaskExecutionContract } from '@/server/lilka/triggers/domain/contracts/task-execution.contract';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
import type { HookHandler, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import type { SystemBehaviorKey } from '@/server/shared/types/system-behavior';
import { BehaviorBindingService } from './behavior-binding.service';
import { createHookTriggerExecutionEnvelope } from './lifecycle-hook-trigger-envelope';

@Injectable()
export class BehaviorAgencyRunnerService {
  constructor(
    @InjectPinoLogger(BehaviorAgencyRunnerService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly taskExecution?: TaskExecutionContract,
    @Optional() private readonly binding?: BehaviorBindingService,
  ) {}

  async run(binding: BehaviorHookBindingEntity, behaviorKey: SystemBehaviorKey, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    assertSystem2Allowed('behavior_agency_execution');
    if (!this.taskExecution || !this.binding) return;
    const bound = await this.binding.resolve(behaviorKey, binding.projectId);
    if (!bound.agencyId) {
      this.logger.warn({ bindingId: binding.id, behaviorKey }, 'Behavior agency not found for hook');
      return;
    }
    const lines = [
      `Lifecycle hook: ${payload.hookEvent}`,
      payload.conversationId ? `Conversation: ${payload.conversationId}` : null,
      payload.toolName ? `Tool: ${payload.toolName}` : null,
      payload.userPrompt ? `User prompt:\n${payload.userPrompt}` : null,
    ].filter(Boolean);
    const input = lines.join('\n\n');
    const envelope = createHookTriggerExecutionEnvelope({
      hookBindingId: binding.id,
      hookEvent: payload.hookEvent,
      projectId: binding.projectId,
      source: {
        conversationId: payload.conversationId,
        messageId: payload.messageId,
        hookEvent: payload.hookEvent,
        toolName: payload.toolName,
      },
      workflowMode: handler.workflowMode,
      stepIds: handler.stepIds,
    });
    const [task, err] = await this.taskExecution.createAgencyTask(bound.agencyId, input, {
      projectId: binding.projectId,
      triggerExecution: envelope,
    });
    if (err || !task) {
      const message = err?.message ?? 'Failed to create agency task for hook';
      this.logger.error({ bindingId: binding.id, error: message }, 'Failed to create agency task for hook');
      throw new Error(message);
    }
    const runAsync = handler.async && payload.hookEvent !== 'SessionEnd';
    if (runAsync) this.taskExecution.executeSafely(task.id);
    else await this.taskExecution.execute(task.id);
  }
}
