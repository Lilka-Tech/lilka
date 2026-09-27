import { describe, expect, it } from 'bun:test';
import { mergeDefaultResponses } from '@/server/lilka/agents/outbound/seed/engine-default-responses-migration.seed';

const response = (id: string, label = id) => ({ id, label, text: `${label} text` });

describe('mergeDefaultResponses', () => {
  it('appends legacy responses onto an empty graph list', () => {
    expect(mergeDefaultResponses([], [response('a'), response('b')])).toEqual([response('a'), response('b')]);
  });

  it('treats an undefined existing list as empty', () => {
    expect(mergeDefaultResponses(undefined, [response('a')])).toEqual([response('a')]);
  });

  it('deduplicates by id, preserving the existing (engine) entry', () => {
    const existing = [{ id: 'a', label: 'engine label', text: 'engine text' }];
    const merged = mergeDefaultResponses(existing, [{ id: 'a', label: 'agent label', text: 'agent text' }, response('b')]);
    expect(merged).toEqual([{ id: 'a', label: 'engine label', text: 'engine text' }, response('b')]);
  });

  it('caps the merged list at the 16-entry schema limit', () => {
    const existing = Array.from({ length: 12 }, (_, index) => response(`e${index}`));
    const incoming = Array.from({ length: 8 }, (_, index) => response(`i${index}`));
    const merged = mergeDefaultResponses(existing, incoming);
    expect(merged).toHaveLength(16);
    expect(merged.slice(0, 12)).toEqual(existing);
  });
});
