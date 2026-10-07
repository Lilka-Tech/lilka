import { Injectable } from '@nestjs/common';
import type { ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryDomainService } from './memory-domain.service';
import { MemoryEnginePipelineService } from './memory-engine-pipeline.service';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { NativeMemoryStoreService } from './native-memory-store.service';

@Injectable()
export class MemoryEngineMaintenanceService {
  constructor(
    private readonly engines: MemoryEngineStoreService,
    private readonly store: NativeMemoryStoreService,
    private readonly domains: MemoryDomainService,
    private readonly pipeline: MemoryEnginePipelineService,
  ) {}
  /** Explicit hook/tool only. Findings are inspectable correction work, never
   * permission to delete a record, invent a source or silently rewrite skills. */
  async run(input: ResolveMemoryStoreInput, principalId: string, originKey: string) {
    const imported = await this.engines.readPortableImport(input);
    if (imported?.state === 'pending-review') throw new Error('Engine configuration import requires review');
    const run = await this.engines.beginRun(input, { kind: 'maintenance', principalId, originKey, sourceIds: [] });
    if (run.state === 'completed') return run.checkpoint;
    if (!run.snapshot.configuration.enabled || !run.snapshot.document.stages.some((stage) => stage.kind === 'maintenance')) return { disabled: true };
    const records = (await this.store.all(input)).filter((record) => !record.deleted);
    const findings: Array<{
      recordId: string;
      revision: number;
      type: 'duplicate' | 'possible-conflict' | 'obsolete' | 'broken-reference' | 'needs-classification';
      relatedRecordId?: string;
    }> = [];
    for (const record of records) {
      if (!record.metadata) findings.push({ recordId: record.id, revision: record.revision, type: 'needs-classification' });
      if (record.metadata?.validity === 'superseded') findings.push({ recordId: record.id, revision: record.revision, type: 'obsolete' });
      try {
        await this.domains.assertLinks(input, record.metadata?.domainId, record.metadata?.skillIds ?? []);
      } catch {
        findings.push({ recordId: record.id, revision: record.revision, type: 'broken-reference' });
      }
      for (const relatedId of record.metadata?.relatedRecordIds ?? [])
        if (!records.some((candidate) => candidate.id === relatedId))
          findings.push({ recordId: record.id, revision: record.revision, type: 'broken-reference', relatedRecordId: relatedId });
      for (const other of records.filter((other) => other.id > record.id)) {
        if (record.digest === other.digest) findings.push({ recordId: record.id, revision: record.revision, type: 'duplicate', relatedRecordId: other.id });
        else if (record.title.trim() && record.title.toLocaleLowerCase() === other.title.toLocaleLowerCase())
          findings.push({ recordId: record.id, revision: record.revision, type: 'possible-conflict', relatedRecordId: other.id });
      }
    }
    const consolidation = await this.pipeline.drain(input);
    const latest = await this.engines.readRun(input, run.id);
    if (!latest) throw new Error('Maintenance run disappeared');
    await this.engines.updateRun(input, {
      runId: run.id,
      expectedRevision: latest.revision,
      state: 'completed',
      checkpoint: {
        findings,
        consolidation,
        recordsInspected: records.length,
        principalSize: records.find((record) => record.path === 'memory.md')?.body.length ?? 0,
      },
    });
    return { findings, consolidation, recordsInspected: records.length };
  }
}
