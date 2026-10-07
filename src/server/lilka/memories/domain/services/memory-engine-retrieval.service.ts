import { Injectable } from '@nestjs/common';
import type { MemoryEngineDocument } from '../memory-engine.types';
import type { ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryDomainService } from './memory-domain.service';
import { selectEngineMemories } from './memory-engine-record-selection';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { type NativeMemoryRecord, NativeMemoryStoreService } from './native-memory-store.service';

export { selectEngineMemories } from './memory-engine-record-selection';
@Injectable()
export class MemoryEngineRetrievalService {
  constructor(
    private readonly engines: MemoryEngineStoreService,
    private readonly store: NativeMemoryStoreService,
    private readonly domains: MemoryDomainService,
  ) {}
  /** Caller supplies captured authorization; this service never chooses owners
   * from query text, searches candidates, or injects the principal. */
  async retrieve(input: ResolveMemoryStoreInput, options: { query?: string; domainId?: string; skillId?: string; maxCharacters?: number } = {}) {
    await this.domains.assertLinks(input, options.domainId, options.skillId ? [options.skillId] : []);
    const imported = await this.engines.readPortableImport(input);
    if (imported?.state === 'pending-review') throw new Error('Engine configuration import requires review');
    const effective = await this.engines.read(input);
    if (!effective.binding.configuration.enabled || !effective.revision.document.stages.some((stage) => stage.kind === 'retrieval'))
      return { records: [], omitted: 0, budget: 0, bytes: 0, total: 0 };
    return selectEngineMemories(effective.revision.document, await this.store.all(input), options);
  }
  async catalog(input: ResolveMemoryStoreInput, options: { offset?: number; limit?: number } = {}) {
    const imported = await this.engines.readPortableImport(input);
    if (imported?.state === 'pending-review') throw new Error('Engine configuration import requires review');
    const effective = await this.engines.read(input);
    if (!effective.binding.configuration.enabled || !effective.revision.document.stages.some((stage) => stage.kind === 'retrieval'))
      return { records: [], total: 0, nextOffset: null };
    const records = (await this.store.all(input)).filter(
      (record) =>
        !record.deleted &&
        record.path !== 'memory.md' &&
        record.metadata?.validity === 'current' &&
        record.metadata.claims.length > 0 &&
        record.metadata.claims.every((claim) => claim.basis !== 'hypothesis' && claim.sourceIds.length > 0),
    );
    const offset = Math.max(0, options.offset ?? 0),
      limit = Math.min(100, Math.max(1, options.limit ?? 30));
    return {
      records: records.slice(offset, offset + limit).map(({ id, path, title, revision, metadata }) => ({
        id,
        path,
        title,
        revision,
        kind: metadata?.kind,
        domainId: metadata?.domainId,
        skillIds: metadata?.skillIds,
      })),
      total: records.length,
      nextOffset: offset + limit < records.length ? offset + limit : null,
    };
  }
}
