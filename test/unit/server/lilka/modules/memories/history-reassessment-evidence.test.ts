import { describe, expect, test } from 'bun:test';
import type { HistoryDeletionProviderOperation } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import type { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import type { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { selectReassessmentEvidence } from '@/server/lilka/memories/domain/services/history-reassessment-evidence';

const write = (id: string, sourceIds: string[], overrides: Partial<MemoryCurationWriteEntity> = {}) =>
  ({
    id,
    sourceIds,
    backend: MemoryBackendKind.OPERATIONAL,
    scopeType: 'user' as MemoryStoreScopeType,
    scopeId: 'owner',
    operation: 'memory_write_page',
    request: { path: 'fact.md' },
    status: 'completed',
    ...overrides,
  }) as MemoryCurationWriteEntity;
const source = (id: string, overrides: Partial<HistorySourceEntity> = {}) =>
  ({
    id,
    principalId: 'owner',
    state: 'available',
    projectId: null,
    ...overrides,
  }) as HistorySourceEntity;
const operation = (): HistoryDeletionProviderOperation => ({
  writeId: 'target',
  backend: MemoryBackendKind.OPERATIONAL,
  scopeType: 'user',
  scopeId: 'owner',
  removedSourceIds: ['removed'],
  retainedSourceIds: ['stale'],
  action: 'reassess',
  state: 'pending',
  residuals: 'not-inspected',
});
const fixture = () => ({
  principalId: 'owner',
  operation: operation(),
  writes: [write('target', ['removed', 'b']), write('peer', ['b', 'a'])],
  sources: [source('a'), source('b')],
  deletedSourceIds: new Set<string>(),
});

describe('reassessment evidence admission', () => {
  test('recomputes sorted unique evidence and ignores unrelated stores/records', () => {
    const input = fixture();
    input.writes.push(write('other', ['foreign'], { scopeId: 'other' }), write('other-record', ['foreign'], { request: { path: 'other.md' } }));
    input.writes.push(write('historical', ['expired-support'], { supersededByBatchId: 'previous-reassessment', status: 'unknown' }));
    expect(selectReassessmentEvidence(input)).toEqual(['a', 'b']);
    input.deletedSourceIds.add('a');
    expect(selectReassessmentEvidence(input)).toEqual(['b']);
  });
  test('rejects uncertain writes and missing provenance', () => {
    for (const status of ['running', 'failed', 'unknown'] as const) {
      const input = fixture();
      input.writes[1]!.status = status;
      expect(() => selectReassessmentEvidence(input)).toThrow('require reconciliation');
    }
    const input = fixture();
    input.writes[1]!.sourceIds = [];
    expect(() => selectReassessmentEvidence(input)).toThrow('provenance is incomplete');
  });
  test('rejects missing, foreign, expired and deleted evidence without dropping it', () => {
    for (const change of [{ principalId: 'other' }, { state: 'expired' }, { state: 'deleted' }, { state: 'unavailable' }] as Partial<HistorySourceEntity>[]) {
      const input = fixture();
      input.sources[0] = source('a', change);
      expect(() => selectReassessmentEvidence(input)).toThrow('source is unavailable');
    }
    const input = fixture();
    input.sources = [];
    expect(() => selectReassessmentEvidence(input)).toThrow('source is unavailable');
  });
  test('binds principal, target record and authorized project slice', () => {
    const input = fixture();
    input.principalId = 'other';
    expect(() => selectReassessmentEvidence(input)).toThrow('principal mismatch');
    input.principalId = 'owner';
    input.operation.writeId = 'missing';
    expect(() => selectReassessmentEvidence(input)).toThrow('target mismatch');
    input.operation.writeId = 'target';
    input.operation.scopeType = 'project';
    input.operation.scopeId = 'project';
    input.writes.forEach((item) => {
      item.scopeType = 'project' as MemoryStoreScopeType;
      item.scopeId = 'project';
    });
    expect(() => selectReassessmentEvidence(input)).toThrow('project mismatch');
    input.sources.forEach((item) => {
      item.projectId = 'project';
    });
    expect(selectReassessmentEvidence(input)).toEqual(['a', 'b']);
  });
  test('requires bounded, nonempty remaining evidence and pending reassessment', () => {
    const input = fixture();
    input.deletedSourceIds = new Set(['a', 'b']);
    expect(() => selectReassessmentEvidence(input)).toThrow('between 1 and 1000');
    input.deletedSourceIds.clear();
    input.writes[1]!.sourceIds = Array.from({ length: 1001 }, (_, i) => `source-${i}`);
    expect(() => selectReassessmentEvidence(input)).toThrow('between 1 and 1000');
    input.operation.action = 'remove';
    expect(() => selectReassessmentEvidence(input)).toThrow('not pending');
  });
});
