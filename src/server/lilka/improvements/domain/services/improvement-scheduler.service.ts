import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as cron from 'node-cron';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { SignalEvaluatorService } from './signal-evaluator.service';

@Injectable()
export class ImprovementSchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private job: ReturnType<typeof cron.schedule> | null = null;
  private running = false;

  constructor(
    @InjectPinoLogger(ImprovementSchedulerService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    private readonly repository: ImprovementRepository,
    private readonly evaluator: SignalEvaluatorService,
  ) {}

  onApplicationBootstrap() {
    this.job = cron.schedule('*/2 * * * *', () => this.tick());
    this.job.start();
    this.logger.info('Improvement scheduler started (every 2 minutes)');
  }

  onApplicationShutdown() {
    this.job?.stop();
    this.logger.info('Improvement scheduler stopped');
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processInactiveConversations();
    } catch (error) {
      this.logger.error(`Scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async processInactiveConversations(): Promise<void> {
    const conversationIds = await this.repository.findConversationIdsWithUnprocessedSignals();
    if (conversationIds.length === 0) return;

    const defaultTimeout = 10;

    for (const conversationId of conversationIds) {
      const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID } });
      if (!conversation) continue;

      const policy = await this.repository.resolvePolicy({ scopeType: 'conversation' as never, scopeId: conversationId as UUID });
      const timeout = policy.inactivityTimeoutMinutes ?? defaultTimeout;
      const cutoff = new Date(Date.now() - timeout * 60_000);

      if (conversation.updatedAt > cutoff) continue;

      this.logger.info(`Processing inactive conversation ${conversationId} (inactive > ${timeout}min)`);
      await this.evaluator.evaluateConversation(conversationId as UUID);
    }
  }
}
