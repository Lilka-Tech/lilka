import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { CronJobRegistryContract } from '@/server/lilka/scheduler/domain/contracts/cron-job-registry.contract';
import type { CronTickEvent } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import { behaviorHookCronSubscriberId } from '@/shared/helpers/cron-schedule.helper';
import { BehaviorHookBindingEntity } from '../../domain/entities/behavior-hook-binding.entity';
import { LifecycleHookExecutorService } from './lifecycle-hook-executor.service';
import { SystemBehaviorService } from './system-behavior.service';

@Injectable()
export class BehaviorHookCronService implements OnModuleInit {
  constructor(
    @InjectPinoLogger(BehaviorHookCronService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(BehaviorHookBindingEntity) private readonly repository: Repository<BehaviorHookBindingEntity>,
    private readonly cronRegistry: CronJobRegistryContract,
    @Optional() private readonly behaviors?: SystemBehaviorService,
    @Optional() private readonly executor?: LifecycleHookExecutorService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.syncAll();
  }

  async syncAll(): Promise<void> {
    const bindings = await this.repository.find({ where: { event: 'Cron' } });
    for (const binding of bindings) {
      this.syncBinding(binding);
    }
    this.logger.info({ count: bindings.length }, 'Synced behavior hook cron schedules');
  }

  syncBinding(binding: Pick<BehaviorHookBindingEntity, 'id' | 'event' | 'enabled' | 'cronExpression' | 'timezone'>): void {
    const subscriberId = behaviorHookCronSubscriberId(binding.id);
    if (binding.event !== 'Cron' || !binding.enabled || !binding.cronExpression?.trim()) {
      this.cronRegistry.unregister(subscriberId);
      return;
    }
    this.cronRegistry.update({
      subscriberId,
      cronExpression: binding.cronExpression.trim(),
      timezone: binding.timezone?.trim() || undefined,
    });
  }

  unregister(bindingId: string): void {
    this.cronRegistry.unregister(behaviorHookCronSubscriberId(bindingId));
  }

  async handleTick(event: CronTickEvent): Promise<void> {
    const bindingId = event.subscriberId.slice('behavior-hook:'.length);
    const binding = await this.repository.findOne({ where: { id: bindingId } });
    if (!binding?.enabled || binding.event !== 'Cron' || binding.behaviorKey === 'session-context') return;

    const behavior = await this.behaviors?.resolve(binding.behaviorKey, binding.projectId);
    if (!behavior?.enabled) return;

    const payload: LifecycleHookPayload = {
      hookEvent: 'Cron',
      projectId: binding.projectId,
      behaviorKeys: [binding.behaviorKey],
      cronExpression: event.cronExpression,
    };

    await this.executeHandlers(binding, payload);
  }

  private async executeHandlers(binding: BehaviorHookBindingEntity, payload: LifecycleHookPayload): Promise<void> {
    for (const handler of binding.handlers) {
      try {
        await this.executor?.execute(binding, handler, payload);
      } catch (error) {
        this.logger.warn({ bindingId: binding.id, error: error instanceof Error ? error.message : String(error) }, 'Behavior hook cron handler failed');
      }
    }
  }
}
