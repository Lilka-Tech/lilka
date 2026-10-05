import { Injectable } from '@nestjs/common';
import type { MemoryEngineDocument } from '../memory-engine.types';
import type { ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryDomainService } from './memory-domain.service';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { type NativeMemoryRecord, NativeMemoryStoreService } from './native-memory-store.service';

export function selectEngineMemories(
  document: MemoryEngineDocument,
  records: NativeMemoryRecord[],
  options: { query?: string; domainId?: string; skillId?: string; maxCharacters?: number } = {},
) {
  const terms = (options.query ?? '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const selected = records
    .filter(
      (record) =>
        !record.deleted &&
        record.path !== 'memory.md' &&
        record.metadata?.validity === 'current' &&
        record.metadata.claims.length > 0 &&
        record.metadata.claims.every((claim) => claim.basis !== 'hypothesis' && claim.sourceIds.length > 0) &&
        (!options.domainId || record.metadata.domainId === options.domainId) &&
        (!options.skillId || record.metadata.skillIds?.includes(options.skillId)),
    )
    .map((record) => ({
      record,
      score: terms.reduce(
        (score, term) => score + (record.title.toLocaleLowerCase().includes(term) ? 3 : 0) + (record.body.toLocaleLowerCase().includes(term) ? 1 : 0),
        0,
      ),
    }))
    .filter((value) => !terms.length || value.score > 0)
    .sort((a, b) => b.score - a.score || a.record.path.localeCompare(b.record.path));
  const limit = document.retrieval.maxResults,
    budget = Math.min(24000, document.retrieval.maxCharacters, options.maxCharacters ?? 24000);
  const matches: NativeMemoryRecord[] = [];
  let bytes = 0,
    omitted = 0;
  for (const { record } of selected.slice(0, limit)) {
    const size = Buffer.byteLength(`${record.title || record.path}\n${record.body}`, 'utf8');
    if (bytes + size > budget) {
      omitted++;
      continue;
    }
    bytes += size;
    matches.push(record);
  }
  return { records: matches, omitted, budget, bytes, total: selected.length };
}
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
