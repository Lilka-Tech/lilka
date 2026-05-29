import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TriggerRuntimeNotifierContract } from '../contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '../entities/trigger.entity';
import { type TriggerCreateData, TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class CreateTriggerUseCase {
  constructor(
    @InjectPinoLogger(CreateTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerRuntimeNotifier: TriggerRuntimeNotifierContract,
  ) {}

  async execute(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.info(`input=${JSON.stringify({ type: data.type, agencyId: data.agencyId })}`);
    try {
      const saved = await this.triggerRepository.create(this.normalize(data));
      this.triggerRuntimeNotifier.notifyCreated(saved);
      this.logger.info(`completed`);
      return saved;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private normalize(data: TriggerCreateData): TriggerCreateData {
    const name = data.name?.trim() || this.defaultName(data.type);
    if (data.type !== TriggerType.WEBHOOK) return { ...data, name };
    return {
      ...data,
      name,
      webhookSlug: normalizeWebhookSlug(data.webhookSlug),
      webhookSecret: data.webhookSecret?.trim() || undefined,
    };
  }

  private defaultName(type: TriggerCreateData['type']): string {
    if (type === TriggerType.CRON) return 'Cron trigger';
    if (type === TriggerType.WEBHOOK) return 'Webhook trigger';
    return 'File trigger';
  }
}

function normalizeWebhookSlug(slug: string | undefined): string {
  const normalized = slug?.trim().toLowerCase();
  if (normalized) return normalized;
  return `wh_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}
