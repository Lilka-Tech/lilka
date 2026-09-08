import { expect, it } from 'bun:test';
import { provenanceRecordRead } from '@/server/lilka/memories/domain/services/provenance-record-read';

for (const backend of ['operational', 'investigative'])
  it(`requires unchanged ${backend} content before provenance reuse`, () => {
    const write = {
      backend,
      scopeType: 'user',
      scopeId: 'owner',
      status: 'completed',
      sourceIds: ['00000000-0000-4000-8000-000000000001'],
      operation: backend === 'operational' ? 'memory_write_page' : 'mempalace_add_drawer',
      request: backend === 'operational' ? { path: 'notes/fact.md', body: 'fact' } : { wing: 'notes', room: 'facts', content: 'fact' },
    } as any;
    const read = provenanceRecordRead(write);
    expect(read.read.name).toBe(backend === 'operational' ? 'memory_read_page' : 'mempalace_get_drawer');
    expect('mutation' in read).toBe(false);
    read.assertUnchanged({ body: 'fact' });
    for (const result of [{ body: 'changed' }, {}, { success: false }, { error: 'private error' }]) {
      expect(() => read.assertUnchanged(result)).toThrow('does not support');
    }
    expect(() => read.assertUnchanged({ body: 'fact' }, new Error('timeout'))).toThrow();
    expect(() => provenanceRecordRead({ ...write, status: 'unknown' })).toThrow();
    expect(() => provenanceRecordRead({ ...write, supersededByBatchId: 'new' })).toThrow();
  });
