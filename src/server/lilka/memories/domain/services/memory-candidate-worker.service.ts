import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { HistoryService } from './history.service';
import { MemoryCandidateService } from './memory-candidate.service';
import { MemoryEnginePipelineService } from './memory-engine-pipeline.service';

/** Resume only persisted, already-authorized extraction work. This worker does
 * not capture new evidence, create maintenance runs, or bypass disabled hooks. */
@Injectable()
export class MemoryCandidateWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private stopping = false;
  private cursorPrincipal?: string;
  private scopeCursor = '';
  constructor(
    private readonly candidates: MemoryCandidateService,
    private readonly history: HistoryService,
    private readonly pipeline: MemoryEnginePipelineService,
  ) {}
  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick().catch(() => undefined), 5000);
    this.timer.unref();
    void this.tick().catch(() => undefined);
  }
  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.active?.catch(() => undefined);
  }
  tick() {
    this.active ??= this.resume().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }
  private async resume() {
    if (this.stopping) return;
    await this.candidates.initialize();
    const principal = await this.history.principal();
    if (this.cursorPrincipal !== principal) {
      this.cursorPrincipal = principal;
      this.scopeCursor = '';
    }
    // Page distinct stores, rather than candidates: a blocked store cannot fill
    // the page. The cursor bounds each tick and rotates through >100 stores.
    const load = (after: string) =>
      this.candidates.db.query(
        "SELECT DISTINCT scope FROM memory_candidates WHERE state='pending' AND json_extract(payload,'$.principalId')=? AND scope>? ORDER BY scope LIMIT 100",
        [principal, after],
      );
    let scopes = await load(this.scopeCursor);
    if (!scopes.length && this.scopeCursor) scopes = await load('');
    for (const { scope } of scopes as { scope: string }[]) {
      this.scopeCursor = scope;
      if (this.stopping || (await this.history.principal()) !== principal) return;
      const [type, id] = [scope.slice(0, scope.indexOf(':')), scope.slice(scope.indexOf(':') + 1)];
      if (type !== 'user' && type !== 'project') continue;
      try {
        const project = type === 'project' ? await this.history.assertProject(id, principal) : undefined;
        if (type === 'user' && id !== principal) continue;
        const input: ResolveMemoryStoreInput = {
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: type === 'project' ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER, id },
          project,
        };
        await this.pipeline.drain(input);
      } catch {
        /* Authorization or configuration failures stay persisted and inspectable. */
      }
    }
  }
}
