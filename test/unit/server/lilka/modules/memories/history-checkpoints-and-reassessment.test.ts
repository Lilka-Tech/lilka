import { describe, expect, it, mock, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { HistoryDeletionProviderOperation } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import type { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import type { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { hasReassessmentResumeConsent } from '@/server/lilka/memories/domain/reassessment-resume-consent';
import { checkpointNamespace } from '@/server/lilka/memories/domain/services/checkpoint-namespace';
import { inspectCheckpointAncestry } from '@/server/lilka/memories/domain/services/git-checkpoint-inspection';
import { checkpointCommitReferences, checkpointTreeEntry, decodeGitCheckpointObject } from '@/server/lilka/memories/domain/services/git-checkpoint-object';
import { checkpointHead, checkpointObjectReader } from '@/server/lilka/memories/domain/services/git-checkpoint-reader';
import { selectReassessmentEvidence } from '@/server/lilka/memories/domain/services/history-reassessment-evidence';
import { reassessmentProviderOperation, reassessmentProviderState } from '@/server/lilka/memories/domain/services/reassessment-provider-operation';
import { HistoryDeletionRouter } from '@/server/lilka/memories/inbound/routers/history-deletion.router';

describe('history-checkpoint-namespace', () => {
  it('discovers only unique owner manifests with bounded authorized enumeration', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const entry = { name: id, directory: true, symbolic: false, file: false };
    let entries = [entry],
      reads = 0;
    const io = {
      list: async () => entries,
      read: async (path: string) => {
        reads++;
        return path.split('/').length === 2 ? '---\nworkspace: lilka\ntype: Scope Manifest\n---\n' : `---\nproject: ${id}\ntype: Scope Manifest\n---\n`;
      },
    };
    expect(await checkpointNamespace('/wiki', id, async () => {}, io)).toEqual({ workspaceDirectory: id, ownerDirectory: id });
    entries = [entry, entry];
    await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('ambiguous');
    entries = Array(129).fill(entry);
    reads = 0;
    await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('budget');
    expect(reads).toBe(0);
    entries = [{ ...entry, symbolic: true }];
    await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('Unsupported');
    await expect(
      checkpointNamespace(
        '/wiki',
        id,
        async () => {
          throw new Error('revoked');
        },
        io,
      ),
    ).rejects.toThrow('revoked');
    expect(reads).toBe(0);
  });
});

describe('history-git-checkpoint-inspection', () => {
  it('finds only the selected historical body and keeps incomplete or revoked reads inconclusive', async () => {
    const objects = new Map<string, Buffer>();
    const add = (type: string, body: Buffer) => {
      const raw = Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]);
      const id = createHash('sha1').update(raw).digest('hex');
      objects.set(id, deflateSync(raw));
      return id;
    };
    const oldBlob = add('blob', Buffer.from('---\ntype: Note\n---\nold synthetic fact'));
    const newBlob = add('blob', Buffer.from('new synthetic fact'));
    const tree = (id: string) => add('tree', Buffer.concat([Buffer.from('100644 note.md\0'), Buffer.from(id, 'hex')]));
    const old = add('commit', Buffer.from(`tree ${tree(oldBlob)}\n\nold`));
    const head = add('commit', Buffer.from(`tree ${tree(newBlob)}\nparent ${old}\n\nnew`));
    let authorized = true,
      reads = 0;
    const input = {
      head,
      path: ['note.md'],
      expectedBody: 'old synthetic fact',
      authorize: async () => {
        if (!authorized) throw new Error('revoked');
      },
      readObject: async (id: string) => {
        reads++;
        const value = objects.get(id);
        if (!value) throw new Error('missing');
        return value;
      },
    };
    expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'present', checkpoint: old, commits: 2 });
    expect(await inspectCheckpointAncestry({ ...input, path: ['other.md'] })).toMatchObject({ state: 'unknown' });
    expect(await inspectCheckpointAncestry({ ...input, expectedBody: 'not present' })).toMatchObject({ state: 'unknown' });
    reads = 0;
    expect(
      await inspectCheckpointAncestry({
        ...input,
        readObject: async (id: string) => {
          reads++;
          authorized = false;
          return objects.get(id)!;
        },
      }),
    ).toMatchObject({ state: 'unknown', objects: 1 });
    expect(reads).toBe(1);
    authorized = true;
    objects.delete(oldBlob);
    expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'unknown' });
    authorized = false;
    reads = 0;
    expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'unknown', objects: 0 });
    expect(reads).toBe(0);
    await expect(inspectCheckpointAncestry({ ...input, path: ['..'] })).rejects.toThrow('Invalid');
  });
});

describe('history-git-checkpoint-object', () => {
  const encode = (raw: Buffer) => ({ id: createHash('sha1').update(raw).digest('hex'), compressed: deflateSync(raw) });
  it('verifies binary loose objects and rejects corrupt, oversized or ambiguous representations', () => {
    const body = Buffer.from([0, 255, 128, 13, 10]);
    const raw = Buffer.concat([Buffer.from('blob 5\0'), body]);
    const object = encode(raw);
    expect(decodeGitCheckpointObject(object.id, object.compressed)).toEqual({ type: 'blob', body });
    expect(() => decodeGitCheckpointObject('0'.repeat(40), object.compressed)).toThrow('cannot be verified');
    expect(() => decodeGitCheckpointObject(object.id, object.compressed.subarray(0, -1))).toThrow('cannot be verified');
    expect(() => decodeGitCheckpointObject(object.id, Buffer.concat([object.compressed, Buffer.from('hidden')]))).toThrow('cannot be verified');
    expect(() => decodeGitCheckpointObject(object.id, Buffer.concat([object.compressed, object.compressed]))).toThrow('cannot be verified');
    expect(() => decodeGitCheckpointObject(object.id, object.compressed, raw.length - 1)).toThrow('cannot be verified');
    for (const header of ['blob 6\0', 'blob 05\0', 'blob -1\0', 'other 5\0', 'blob 9007199254740992\0']) {
      const invalid = encode(Buffer.concat([Buffer.from(header), body]));
      expect(() => decodeGitCheckpointObject(invalid.id, invalid.compressed)).toThrow('cannot be verified');
    }
    const bomb = encode(Buffer.concat([Buffer.from('blob 100000\0'), Buffer.alloc(100000)]));
    expect(() => decodeGitCheckpointObject(bomb.id, bomb.compressed, 1024)).toThrow('cannot be verified');
    for (const limit of [0, -1, 1.5, 4 * 1024 * 1024 + 1]) {
      expect(() => decodeGitCheckpointObject(object.id, object.compressed, limit)).toThrow('Invalid');
    }
    expect(() => decodeGitCheckpointObject('../unsafe', object.compressed)).toThrow('Invalid');
    expect(() => decodeGitCheckpointObject('a'.repeat(64), object.compressed)).toThrow('Invalid');
  });

  it('selects exact tree entries and refuses links, duplicate names and malformed parent chains', () => {
    const id = 'a'.repeat(40),
      parent = 'b'.repeat(40);
    const commit = (headers: string) => ({ type: 'commit' as const, body: Buffer.from(`${headers}\n\nSynthetic message`) });
    expect(checkpointCommitReferences(commit(`tree ${id}\nparent ${parent}\nauthor Synthetic`))).toEqual({ tree: id, parents: [parent] });
    for (const headers of [`parent ${parent}`, `tree ${id}\ntree ${id}`, `tree invalid`, `tree ${id}\nparent ${parent}\nparent ${parent}`]) {
      expect(() => checkpointCommitReferences(commit(headers))).toThrow();
    }
    const entry = (mode: string, name: string) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(id, 'hex')]);
    const tree = (entries: Buffer[]) => ({ type: 'tree' as const, body: Buffer.concat(entries) });
    const normal = tree([entry('40000', 'facts'), entry('100644', 'note.md')]);
    expect(checkpointTreeEntry(normal, 'facts')).toEqual({ type: 'tree', id });
    expect(checkpointTreeEntry(normal, 'note.md')).toEqual({ type: 'blob', id });
    expect(checkpointTreeEntry(normal, 'missing')).toBeNull();
    for (const name of ['..', '.', '../facts', 'facts/child', 'facts\\child', 'bad\nname']) {
      expect(() => checkpointTreeEntry(normal, name)).toThrow();
    }
    for (const mode of ['120000', '160000', 'invalid']) {
      expect(() => checkpointTreeEntry(tree([entry(mode, 'selected')]), 'selected')).toThrow();
    }
    expect(() => checkpointTreeEntry(tree([entry('100644', 'selected'), entry('100644', 'selected')]), 'selected')).toThrow();
    expect(() => checkpointTreeEntry({ type: 'tree', body: entry('100644', 'selected').subarray(0, -1) }, 'selected')).toThrow();
  });
});

describe('history-git-checkpoint-reader', () => {
  it('resolves only stable loose local refs with authorization around every read', async () => {
    const id = 'a'.repeat(40);
    let calls = 0,
      auth = 0;
    const files: Record<string, string> = { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${id}\n` };
    const read = async (_root: string, path: string) => {
      calls++;
      return files[path];
    };
    const authorize = async () => {
      auth++;
    };
    expect(await checkpointHead('/store/wiki', authorize, read)).toBe(id);
    expect(calls).toBe(4);
    expect(auth).toBe(8);
    files['.git/HEAD'] = id;
    expect(await checkpointHead('/store/wiki', authorize, read)).toBe(id);
    for (const invalid of ['ref: refs/heads/../outside\n', 'ref: refs/heads//main\n', 'ref: refs/tags/main\n', 'ref: /outside\n', 'x'.repeat(1025)]) {
      files['.git/HEAD'] = invalid;
      await expect(checkpointHead('/store/wiki', authorize, read)).rejects.toThrow();
    }
    files['.git/HEAD'] = 'ref: refs/heads/main\n';
    calls = 0;
    await expect(
      checkpointHead('/store/wiki', authorize, async (...args) => {
        const value = await read(...args);
        if (calls === 2) files['.git/refs/heads/main'] = `${'b'.repeat(40)}\n`;
        return value;
      }),
    ).rejects.toThrow('changed');
    calls = 0;
    await expect(
      checkpointHead(
        '/store/wiki',
        async () => {
          throw new Error('revoked');
        },
        read,
      ),
    ).rejects.toThrow('revoked');
    expect(calls).toBe(0);
  });

  it('binds binary reads to the exact loose-object path and validates native transport', async () => {
    const calls: string[][] = [];
    let value: unknown = '00ff80';
    const reader = checkpointObjectReader('/authorized/wiki', async (...args) => {
      calls.push(args);
      return value;
    });
    const id = 'a'.repeat(40);
    expect(await reader(id, 3)).toEqual(Buffer.from([0, 255, 128]));
    expect(calls).toEqual([['/authorized/wiki', `.git/objects/aa/${'a'.repeat(38)}`, '3']]);
    for (const invalid of ['', '0', 'GG', 'FF', '00112233', null, ['00']]) {
      value = invalid;
      await expect(reader(id, 3)).rejects.toThrow('Invalid checkpoint binary response');
    }
    const before = calls.length;
    for (const invalid of ['../objects', 'A'.repeat(40), 'a'.repeat(64)]) await expect(reader(invalid, 3)).rejects.toThrow('Invalid checkpoint read');
    for (const limit of [0, -1, 1.5, Infinity, 4 * 1024 * 1024 + 1]) await expect(reader(id, limit)).rejects.toThrow('Invalid checkpoint read');
    expect(calls.length).toBe(before);
  });
});

describe('history-reassessment-evidence', () => {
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
});

describe('history-reassessment-resume-consent', () => {
  it('requires an exact explicit grant and never schedules legacy or uncertain reassessments', () => {
    const principalId = randomUUID(),
      id = randomUUID();
    const batch = {
      id,
      batchKey: 'synthetic-batch-key',
      state: 'pending',
      authority: {
        principalId,
        batchId: id,
        target: { type: MemoryStoreScopeType.USER, id: principalId },
        policyVersion: 2,
        capturePolicyVersion: 3,
        reassessment: { deletionId: randomUUID(), writeId: randomUUID() },
      },
    };
    expect(hasReassessmentResumeConsent(batch, principalId)).toBe(false);
    const granted = {
      ...batch,
      reassessmentResumeConsent: {
        version: 1,
        principalId,
        batchId: id,
        batchKey: batch.batchKey,
        policyVersion: 2,
        capturePolicyVersion: 3,
        authorizedAt: new Date().toISOString(),
      },
    };
    expect(hasReassessmentResumeConsent(granted, principalId)).toBe(true);
    for (const state of ['running', 'unknown', 'partial', 'failed', 'completed', 'cancelled']) {
      expect(hasReassessmentResumeConsent({ ...granted, state }, principalId)).toBe(false);
    }
    for (const patch of [
      { principalId: randomUUID() },
      { batchId: randomUUID() },
      { batchKey: 'changed' },
      { policyVersion: 4 },
      { capturePolicyVersion: 4 },
      { version: 2 },
      { authorizedAt: 'invalid' },
      { extra: true },
    ]) {
      expect(hasReassessmentResumeConsent({ ...granted, reassessmentResumeConsent: { ...granted.reassessmentResumeConsent, ...patch } }, principalId)).toBe(
        false,
      );
    }
    expect(hasReassessmentResumeConsent(granted, randomUUID())).toBe(false);
    expect(hasReassessmentResumeConsent({ ...granted, authority: { ...batch.authority, reassessment: undefined } }, principalId)).toBe(false);
  });
});

describe('history-reassessment-router', () => {
  test('requires explicit model acknowledgement and an owned pending reassessment operation', async () => {
    const id = randomUUID(),
      operationId = randomUUID(),
      batchId = randomUUID();
    let authorized = true;
    let action = 'reassess';
    let state = 'pending';
    const status = mock(async () => {
      if (!authorized) throw new Error('private authorization detail');
      return { id, providerOperations: [{ writeId: operationId, action, state }] };
    });
    const enqueue = mock(async () => ({ id: batchId }));
    const runReassessment = mock(async () => ({ processed: 1 }));
    const router = new HistoryDeletionRouter({ status } as any, {} as any, { enqueue } as any, { runReassessment } as any);
    await expect(router.reassess({ id, operationId, acknowledgeModelProcessing: false } as any)).rejects.toThrow();
    expect(status).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    const input = { id, operationId, acknowledgeModelProcessing: true as const };
    authorized = false;
    await expect(router.reassess(input)).rejects.toMatchObject({ code: 'BAD_REQUEST', cause: undefined });
    await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
    expect(enqueue).not.toHaveBeenCalled();
    authorized = true;
    await expect(router.reassess({ ...input, operationId: randomUUID() })).rejects.toThrow('inspect the persisted');
    action = 'remove';
    await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
    action = 'reassess';
    state = 'reassessed';
    await expect(router.reassess(input)).rejects.toThrow('inspect the persisted');
    expect(enqueue).not.toHaveBeenCalled();
    state = 'pending';
    expect(await router.reassess(input)).toEqual({ batchId, processed: 1 });
    expect(enqueue).toHaveBeenCalledWith(id, operationId, { resumeInterrupted: true, authorizeScheduledResume: true });
    expect(runReassessment).toHaveBeenCalledWith(batchId);
  });
});

describe('reassessment-provider-operation', () => {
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
});
