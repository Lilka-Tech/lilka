import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { NativeMemoryMigrationService } from './native-memory-migration.service';
import { NativeMemoryProjectionService } from './native-memory-projection.service';
import { NativeMemoryStoreService } from './native-memory-store.service';

/** Periodic reconciliation covers changes made while the app was closed and
 * missed filesystem events. Each persisted scope retains its original owner. */
@Injectable()
export class NativeMemorySyncWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopped = false;
  private readonly logger = new Logger(NativeMemorySyncWorker.name);

  constructor(
    private readonly store: NativeMemoryStoreService,
    private readonly projection: NativeMemoryProjectionService,
    private readonly migration: NativeMemoryMigrationService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.tick().catch(() => this.logger.warn('Memory synchronization initialization failed; retrying on next interval'));
    }, 5_000);
    this.timer.unref?.();
    void this.tick().catch(() => this.logger.warn('Memory synchronization initialization failed; retrying on next interval'));
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running?.catch(() => undefined);
  }

  tick(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) return this.running;
    this.running = this.reconcileScopes().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async reconcileScopes(): Promise<void> {
    await this.store.initialize();
    const scopes: Array<{ scope: string }> = await this.store.db.query('SELECT DISTINCT scope FROM native_memories');
    const projects = await this.store.db.getRepository(ProjectEntity).findBy({ harnessSharingEnabled: true });
    for (const project of projects) {
      const scope = `${MemoryStoreScopeType.PROJECT}:${project.id}`;
      if (!scopes.some((row) => row.scope === scope)) scopes.push({ scope });
    }
    for (const row of scopes) {
      if (this.stopped) break;
      const separator = row.scope.indexOf(':');
      const type = row.scope.slice(0, separator);
      const id = row.scope.slice(separator + 1);
      if (type !== MemoryStoreScopeType.USER && type !== MemoryStoreScopeType.PROJECT) continue;
      const project = type === MemoryStoreScopeType.PROJECT ? await this.store.db.getRepository(ProjectEntity).findOneBy({ id }) : undefined;
      if (type === MemoryStoreScopeType.PROJECT && !project?.harnessSharingEnabled) continue;
      const input: ResolveMemoryStoreInput = { backend: MemoryBackendKind.OPERATIONAL, scope: { type, id }, project };
      // A bad scope must not stop unrelated scopes. Projection errors remain
      // visible through its persisted status; retry on the next tick.
      try {
        const result = await this.migration.migrate(input);
        if (result.conflicts) continue;
        await this.projection.reconcile(input);
      } catch {
        /* No private document content is logged. */
      }
    }
  }
}
