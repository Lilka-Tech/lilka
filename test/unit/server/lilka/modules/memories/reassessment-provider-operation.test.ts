import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';

test('binds replacement/removal to audited page or logical drawer and excludes extra write arguments', () => {
  const id = randomUUID();
  const decision = { outcome: 'replace' as const, content: 'new', sourceIds: [id], reviewedSourceIds: [id] };
  const page = {
    backend: 'operational',
    scopeType: 'user',
    scopeId: id,
    operation: 'memory_write_page',
    request: { path: 'fact.md', body: 'old', workspace: 'untrusted-old-extra' },
  } as unknown as MemoryCurationWriteEntity;
  expect(reassessmentProviderOperation(page, decision).mutation).toEqual({ name: 'memory_write_page', args: { path: 'fact.md', body: 'new' } });
  expect(reassessmentProviderOperation(page, { outcome: 'remove', reason: 'unsupported', reviewedSourceIds: [id] }).access).toBe('forget');
  const drawer = {
    ...page,
    backend: 'investigative',
    operation: 'mempalace_add_drawer',
    request: { wing: 'wing', room: 'room', content: 'old' },
  } as MemoryCurationWriteEntity;
  const original = reassessmentProviderOperation(drawer, decision);
  expect(original.mutation.name).toBe('mempalace_update_drawer');
  expect(original.mutation.args.drawer_id).toBe(original.read.args.drawer_id);
  expect(original.mutation.args).not.toHaveProperty('wing');
  const update = { ...drawer, operation: 'mempalace_update_drawer', request: { drawer_id: original.read.args.drawer_id, content: 'new' } };
  expect(reassessmentProviderOperation(update, { ...decision, content: 'newer' }).identity).toBe(original.identity);
  expect(() => reassessmentProviderOperation(page, { ...decision, path: 'other' } as any)).toThrow();
  expect(() => reassessmentProviderOperation({ ...page, backend: 'investigative' } as MemoryCurationWriteEntity, decision)).toThrow();
  const plan = reassessmentProviderOperation(page, decision);
  expect(reassessmentProviderState(plan, { body: 'old' })).toBe('original');
  expect(reassessmentProviderState(plan, { body: 'new' })).toBe('desired');
  expect(reassessmentProviderState(plan, { body: 'someone else changed this' })).toBe('conflict');
  expect(reassessmentProviderState(plan, { body: 'new' }, new Error('timeout'))).toBe('unknown');
  expect(reassessmentProviderState(plan, { success: true })).toBe('unknown');
  expect(reassessmentProviderState(plan, { isError: true, body: 'new' })).toBe('unknown');
  expect(reassessmentProviderState(plan, { success: false, body: 'new' })).toBe('unknown');
  const missing = { error: `Drawer not found: ${original.read.args.drawer_id}` };
  expect(reassessmentProviderState(original, missing)).toBe('conflict');
  const removal = reassessmentProviderOperation(drawer, { outcome: 'remove', reason: 'unsupported', reviewedSourceIds: [id] });
  expect(reassessmentProviderState(removal, missing)).toBe('desired');
});
