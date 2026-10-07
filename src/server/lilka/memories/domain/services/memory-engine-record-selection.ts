import type { MemoryEngineDocument } from '../memory-engine.types';
import type { NativeMemoryRecord } from './native-memory-store.service';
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
