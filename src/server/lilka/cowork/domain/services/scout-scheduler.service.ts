import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import * as chokidar from 'chokidar';
import { PinoLogger } from 'nestjs-pino';
import * as cron from 'node-cron';
import { EnvAdapter } from '@/server/shared/infrastructure/env/env.adapter';
import { FilesystemContract } from '../contracts/filesystem.contract';
import { ScoutClassifierContract } from '../contracts/scout-classifier.contract';
import { ScoutCursorRepository } from '../repositories/scout-cursor.repository';
import { ScoutJobRepository } from '../repositories/scout-job.repository';

@Injectable()
export class ScoutSchedulerService implements OnModuleInit, OnModuleDestroy {
  private task?: cron.ScheduledTask;
  private watcher?: chokidar.FSWatcher;
  private readonly debounce = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly logger: PinoLogger,
    private readonly env: EnvAdapter,
    private readonly filesystem: FilesystemContract,
    private readonly scout: ScoutClassifierContract,
    private readonly cursorRepo: ScoutCursorRepository,
    private readonly jobRepo: ScoutJobRepository,
  ) {
    this.logger.setContext(ScoutSchedulerService.name);
  }

  async onModuleInit(): Promise<void> {
    if (this.env.getOrDefault<string>('SCOUT_SCHEDULER_ENABLED', 'true') === 'false') return;
    const interval = this.env.getOrDefault('SCOUT_SCAN_INTERVAL_CRON', '*/5 * * * *');
    this.task = cron.schedule(interval, () => void this.tick());
    await this.refreshWatchers();
    void this.tick();
  }

  async onModuleDestroy(): Promise<void> {
    this.task?.stop();
    await this.watcher?.close();
    for (const timer of this.debounce.values()) clearTimeout(timer);
  }

  async tick(): Promise<void> {
    const limit = Number(this.env.getOrDefault('SCOUT_MAX_BATCH', '25'));
    await this.enqueueRecentPaths();
    const jobs = await this.jobRepo.findDue(limit);
    for (const job of jobs) {
      await this.runJob(job.id, job.path).catch((error) => {
        this.logger.error(`Scout job ${job.id} failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    await this.refreshWatchers();
  }

  private async enqueueRecentPaths(): Promise<void> {
    const limit = Number(this.env.getOrDefault('SCOUT_RECENT_PATH_LIMIT', '25'));
    const cursors = await this.cursorRepo.findRecent(limit);
    let priority = 100;
    for (const cursor of cursors) {
      await this.jobRepo.enqueue(cursor.path, cursor.userProfileId ?? undefined, priority);
      priority -= 1;
    }
  }

  private async runJob(id: string, path: string): Promise<void> {
    const due = (await this.jobRepo.findDue(500)).find((job) => job.id === id);
    if (!due) return;
    await this.jobRepo.markRunning(id);
    try {
      const files = await this.filesystem.listDirectory(path);
      const classifiable = files.filter((file) => !file.isDirectory).slice(0, Number(this.env.getOrDefault('SCOUT_MAX_BATCH', '25')));
      const classifications = classifiable.length > 0 ? await this.scout.classify(classifiable) : [];
      await this.jobRepo.markCompleted(id, classifications);
    } catch (error) {
      await this.jobRepo.markFailed(due, error instanceof Error ? error.message : String(error));
    }
  }

  private async refreshWatchers(): Promise<void> {
    const cursors = await this.cursorRepo.findRecent(Number(this.env.getOrDefault('SCOUT_RECENT_PATH_LIMIT', '25')));
    const paths = cursors.map((cursor) => cursor.path);
    await this.watcher?.close();
    if (paths.length === 0) return;
    this.watcher = chokidar.watch(paths, { ignoreInitial: true, depth: 0 });
    this.watcher.on('all', (_event, changedPath) => {
      const owner = cursors.find((cursor) => changedPath.startsWith(cursor.path));
      if (!owner) return;
      const existing = this.debounce.get(owner.path);
      if (existing) clearTimeout(existing);
      this.debounce.set(
        owner.path,
        setTimeout(() => {
          this.debounce.delete(owner.path);
          void this.jobRepo.enqueue(owner.path, owner.userProfileId ?? undefined, 200);
        }, 750),
      );
    });
  }
}
