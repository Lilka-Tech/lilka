import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { MemoryCandidate } from '../memory-candidate.types';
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
    const rows = await this.candidates.db.query(
      "SELECT payload FROM memory_candidates WHERE state='pending' AND json_extract(payload,'$.principalId')=? ORDER BY id LIMIT 100",
      [principal],
    );
    const scopes = new Map<string, MemoryCandidate>();
    for (const row of rows) {
      const value: MemoryCandidate = JSON.parse(row.payload);
      if (value.principalId === principal) scopes.set(value.scope, value);
    }
    for (const candidate of scopes.values()) {
      if (this.stopping || (await this.history.principal()) !== principal) return;
      const [type, id] = candidate.scope.split(':');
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
