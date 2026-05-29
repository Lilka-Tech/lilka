import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';

export interface FireWebhookTriggerResult {
  accepted: true;
  triggerId: string;
  taskId: string | null;
}

@Injectable()
export class FireWebhookTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireWebhookTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
  ) {}

  async execute(slug: string, payload: unknown, providedSecret?: string | null): Promise<FireWebhookTriggerResult> {
    this.logger.info(`input=${JSON.stringify({ slug })}`);
    const trigger = await this.triggerRepository.findByWebhookSlug(slug);
    if (!trigger || trigger.type !== 'webhook') {
      throw new NotFoundException('Webhook trigger not found');
    }
    if (!trigger.isActive) {
      throw new BadRequestException('Webhook trigger is inactive');
    }
    if (trigger.webhookSecret && trigger.webhookSecret !== providedSecret) {
      throw new UnauthorizedException('Invalid webhook secret');
    }

    const [task, taskErr] = await this.taskExecution.createAgencyTask(trigger.agencyId, this.toTaskInput(trigger.name, payload));
    if (taskErr) {
      throw new BadRequestException(taskErr.message);
    }

    this.logger.info(`completed taskId=${task?.id ?? 'null'}`);
    return { accepted: true, triggerId: trigger.id, taskId: task?.id ?? null };
  }

  private toTaskInput(name: string | null, payload: unknown): string {
    const label = name?.trim() || 'Webhook trigger';
    const serializedPayload = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {}, null, 2);
    return `${label} disparou via webhook.\n\nPayload:\n${serializedPayload}`;
  }
}
