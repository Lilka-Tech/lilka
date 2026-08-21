import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';

export class WorkspacePromotionLeaseBusyError extends Error {
  constructor(key: string) {
    super(`Workspace promotion for "${key}" is already running in another process.`);
    this.name = 'WorkspacePromotionLeaseBusyError';
  }
}

/**
 * Cross-process exclusion for destination-branch mutations.
 *
 * The lease lives in the same SQLite database as the lineage state, so a
 * second Lilka process and a restarted process observe the same owner. An
 * expired owner can be replaced atomically; release is owner-token guarded.
 */
@Injectable()
export class WorkspacePromotionLeaseService {
  static readonly DEFAULT_TTL_MS = 2 * 60 * 1000;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(WorkspacePromotionLeaseService.name) private readonly logger: PinoLogger,
  ) {}

  async withLease<T>(key: string, operation: () => Promise<T>, ttlMs = WorkspacePromotionLeaseService.DEFAULT_TTL_MS): Promise<T> {
    const ownerToken = randomUUID();
    await this.ensureTable();
    const acquired = await this.acquire(key, ownerToken, ttlMs);
    if (!acquired) throw new WorkspacePromotionLeaseBusyError(key);

    const heartbeat = setInterval(() => void this.renew(key, ownerToken, ttlMs), Math.max(1_000, Math.floor(ttlMs / 3)));
    heartbeat.unref?.();
    try {
      return await operation();
    } finally {
      clearInterval(heartbeat);
      await this.release(key, ownerToken);
    }
  }

  private async ensureTable(): Promise<void> {
    await this.dataSource.query(`CREATE TABLE IF NOT EXISTS workspace_promotion_lease (
      lockKey text PRIMARY KEY NOT NULL,
      ownerToken text NOT NULL,
      expiresAt integer NOT NULL,
      updatedAt integer NOT NULL
    )`);
  }

  private async acquire(key: string, ownerToken: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    await this.dataSource.query(
      `INSERT INTO workspace_promotion_lease(lockKey, ownerToken, expiresAt, updatedAt)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(lockKey) DO UPDATE SET
         ownerToken = excluded.ownerToken,
         expiresAt = excluded.expiresAt,
         updatedAt = excluded.updatedAt
       WHERE workspace_promotion_lease.expiresAt <= ?`,
      [key, ownerToken, now + ttlMs, now, now],
    );
    const result = (await this.dataSource.query('SELECT ownerToken FROM workspace_promotion_lease WHERE lockKey = ?', [key])) as Array<{
      ownerToken: string;
    }>;
    return result.some((row) => row.ownerToken === ownerToken);
  }

  private async renew(key: string, ownerToken: string, ttlMs: number): Promise<void> {
    const now = Date.now();
    try {
      await this.dataSource.query('UPDATE workspace_promotion_lease SET expiresAt = ?, updatedAt = ? WHERE lockKey = ? AND ownerToken = ?', [
        now + ttlMs,
        now,
        key,
        ownerToken,
      ]);
    } catch (error) {
      this.logger.warn(`workspace promotion lease heartbeat failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async release(key: string, ownerToken: string): Promise<void> {
    try {
      await this.dataSource.query('DELETE FROM workspace_promotion_lease WHERE lockKey = ? AND ownerToken = ?', [key, ownerToken]);
    } catch (error) {
      this.logger.warn(`workspace promotion lease release failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
