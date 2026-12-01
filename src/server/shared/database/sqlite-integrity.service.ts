import { type BeforeApplicationShutdown, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

/** Fails startup on corrupt local state and checkpoints WAL before shutdown. */
@Injectable()
export class SqliteIntegrityService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(SqliteIntegrityService.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.dataSource.options.type !== 'sqlite') return;
    const rows = (await this.dataSource.query('PRAGMA quick_check')) as Array<Record<string, string>>;
    const failures = rows.map((row) => row.quick_check).filter((result) => result !== 'ok');
    if (failures.length > 0) throw new Error(`SQLite quick_check failed: ${failures.join('; ')}`);
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (!this.dataSource.isInitialized || this.dataSource.options.type !== 'sqlite') return;
    try {
      await this.dataSource.query('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (error) {
      this.logger.warn(`SQLite WAL checkpoint failed during shutdown: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
