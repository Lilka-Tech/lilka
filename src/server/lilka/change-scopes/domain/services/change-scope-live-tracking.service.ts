import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SyncWatchContract } from '@/server/lilka/filesystem-watcher/domain/contracts/sync-watch.contract';
import { ChangeScopeService } from './change-scope.service';
import { ChangeSnapshotService } from './change-snapshot.service';

type ActiveTracker = {
  controller: AbortController;
  consumers: Set<string>;
  snapshotTimer: ReturnType<typeof setTimeout> | null;
  run: Promise<void>;
};

@Injectable()
export class ChangeScopeLiveTrackingService implements OnModuleDestroy {
  private readonly trackers = new Map<string, ActiveTracker>();
  private static readonly SNAPSHOT_DEBOUNCE_MS = 350;

  constructor(
    private readonly watcher: SyncWatchContract,
    private readonly scopes: ChangeScopeService,
    private readonly snapshots: ChangeSnapshotService,
    @InjectPinoLogger(ChangeScopeLiveTrackingService.name) private readonly logger: PinoLogger,
  ) {}

  start(scopeId: string, workspacePath: string, consumerId: string): void {
    const existing = this.trackers.get(scopeId);
    if (existing) {
      existing.consumers.add(consumerId);
      return;
    }
    const controller = new AbortController();
    const tracker: ActiveTracker = {
      controller,
      consumers: new Set([consumerId]),
      snapshotTimer: null,
      run: Promise.resolve(),
    };
    tracker.run = this.run(scopeId, workspacePath, tracker).catch((error) => {
      if (!controller.signal.aborted) this.logger.warn(`scopeId="${scopeId}" live tracking stopped: ${error instanceof Error ? error.message : String(error)}`);
    });
    this.trackers.set(scopeId, tracker);
  }

  async stop(scopeId: string, consumerId: string, flush = true): Promise<void> {
    const tracker = this.trackers.get(scopeId);
    if (!tracker) return;
    tracker.consumers.delete(consumerId);
    if (tracker.consumers.size) return;
    if (tracker.snapshotTimer) clearTimeout(tracker.snapshotTimer);
    tracker.controller.abort();
    this.trackers.delete(scopeId);
    await tracker.run.catch(() => undefined);
    if (flush) await this.snapshots.capture(scopeId).catch((error) => this.logger.warn(`scopeId="${scopeId}" final snapshot failed: ${error}`));
  }

  async onModuleDestroy(): Promise<void> {
    const active = [...this.trackers.entries()];
    this.trackers.clear();
    for (const [, tracker] of active) {
      if (tracker.snapshotTimer) clearTimeout(tracker.snapshotTimer);
      tracker.controller.abort();
    }
    await Promise.all(active.map(([, tracker]) => tracker.run.catch(() => undefined)));
  }

  private async run(scopeId: string, workspacePath: string, tracker: ActiveTracker): Promise<void> {
    for await (const changedPaths of this.watcher.subscribe(workspacePath, tracker.controller.signal, { recursive: true })) {
      if (tracker.controller.signal.aborted) return;
      await this.scopes.markFilesystemChanged(scopeId, changedPaths);
      if (tracker.snapshotTimer) clearTimeout(tracker.snapshotTimer);
      tracker.snapshotTimer = setTimeout(() => {
        tracker.snapshotTimer = null;
        void this.snapshots.capture(scopeId).catch((error) => this.logger.warn(`scopeId="${scopeId}" snapshot failed: ${error}`));
      }, ChangeScopeLiveTrackingService.SNAPSHOT_DEBOUNCE_MS);
    }
  }
}
