import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerWatcherNotifierContract } from '../contracts/trigger-watcher-notifier.contract';
import type { TriggerCreateData } from '../dtos/trigger.dto';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class CreateTriggerUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly triggerWatcherNotifier: TriggerWatcherNotifierContract,
  ) {}

  async execute(data: TriggerCreateData): Promise<TriggerEntity> {
    this.logger.info(`input=${JSON.stringify({ type: data.type, agencyId: data.agencyId })}`);
    try {
      const saved = await this.triggerRepository.create(this.normalize(data));
      this.triggerWatcherNotifier.notifyCreated(saved);
      this.logger.info(`completed`);
      return saved;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private normalize(data: TriggerCreateData): TriggerCreateData {
    const name = data.name?.trim() || this.defaultName(data.type);
    if (data.type !== 'webhook') return { ...data, name };
    return {
      ...data,
      name,
      webhookSlug: normalizeWebhookSlug(data.webhookSlug),
      webhookSecret: data.webhookSecret?.trim() || undefined,
    };
  }

  private defaultName(type: TriggerCreateData['type']): string {
    if (type === 'cron') return 'Cron trigger';
    if (type === 'webhook') return 'Webhook trigger';
    return 'File trigger';
  }
}

function normalizeWebhookSlug(slug: string | undefined): string {
  const normalized = slug?.trim().toLowerCase();
  if (normalized) return normalized;
  return `wh_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}
