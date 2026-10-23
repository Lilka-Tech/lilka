import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE } from './conversation-orphan.helper';
import { ConversationOrphanPrefixRecoveryService } from './conversation-orphan-prefix-recovery.service';

@Injectable()
export class ConversationGenerationBootstrapService {
  constructor(
    @InjectPinoLogger(ConversationGenerationBootstrapService.name)
    private readonly logger: PinoLogger,
    private readonly runRepo: ConversationGenerationRunRepository,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly prefixRecovery?: ConversationOrphanPrefixRecoveryService,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    this.logger.info('rescuing orphaned conversation generation runs');
    await this.ensureInterruptionColumns();

    const orphaned = await this.runRepo.findByStatuses(['pending', 'running']);
    for (const run of orphaned) {
      try {
        await this.prefixRecovery?.recover(run.id);
        const completedAt = new Date().toISOString();
        await this.runRepo.update(run.id, {
          status: 'error',
          error: run.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
          errorCode: 'runtime_restart',
          canResend: true,
          completedAt,
        });
        this.logger.warn(`rescued conversation generation run ${run.id} → error`);
      } catch (err) {
        this.logger.error(`failed to rescue conversation generation run ${run.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger.info(`rescue completed (orphaned=${orphaned.length})`);
  }

  private async ensureInterruptionColumns(): Promise<void> {
    if (!this.dataSource) return;
    await serializeDataSourceWrite(this.dataSource, () => this.applyInterruptionColumns());
  }

  private async applyInterruptionColumns(): Promise<void> {
    if (!this.dataSource) return;
    const columns = new Set(
      ((await this.dataSource.query('PRAGMA table_info("conversation_generation_run_entity")')) as Array<{ name: string }>).map((column) => column.name),
    );
    const additions: Array<[string, string]> = [
      ['errorCode', 'varchar'],
      ['canResend', 'boolean NOT NULL DEFAULT 0'],
      ['interruptedBackend', 'varchar'],
      ['interruptionTimeoutMs', 'integer'],
      ['executorKind', "text NOT NULL DEFAULT 'generative'"],
      ['effectivePolicyHash', 'text'],
      ['capabilitySetHash', 'text'],
      ['policySnapshotVersion', 'integer'],
      ['checkpointVersion', 'integer'],
      ['waitingRequestId', 'text'],
      ['checkpointId', 'text'],
      ['stepCount', 'integer NOT NULL DEFAULT 0'],
      ['effectCount', 'integer NOT NULL DEFAULT 0'],
      ['closedCheckpoint', 'text'],
      ['closedTrace', "text NOT NULL DEFAULT '[]'"],
    ];
    for (const [name, definition] of additions) {
      if (!columns.has(name)) await this.dataSource.query(`ALTER TABLE "conversation_generation_run_entity" ADD COLUMN "${name}" ${definition}`);
    }
  }
}
