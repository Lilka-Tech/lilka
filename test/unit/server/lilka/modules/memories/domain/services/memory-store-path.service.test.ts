import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const PROJECT_ID = '00000000-0000-4000-8000-000000000002';

describe('MemoryStorePathService', () => {
  it('keeps personal stores inside an overridden desktop profile unless the store root is explicit', () => {
    const previousData = process.env.LILKA_DATA_DIR;
    const previousMemory = process.env.LILKA_MEMORY_USER_ROOT;
    try {
      process.env.LILKA_DATA_DIR = '/tmp/lilka-history-profile-fixture';
      delete process.env.LILKA_MEMORY_USER_ROOT;
      const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: USER_ID } };
      expect(new MemoryStorePathService().resolveDataDir(input)).toBe(`/tmp/lilka-history-profile-fixture/memory/users/${USER_ID}/ai-memory`);
      process.env.LILKA_MEMORY_USER_ROOT = '/tmp/lilka-explicit-memory';
      expect(new MemoryStorePathService().resolveDataDir(input)).toBe(`/tmp/lilka-explicit-memory/${USER_ID}/ai-memory`);
      expect(new MemoryStorePathService('/tmp/lilka-injected-memory').resolveDataDir(input)).toBe(`/tmp/lilka-injected-memory/${USER_ID}/ai-memory`);
      delete process.env.LILKA_MEMORY_USER_ROOT;
      delete process.env.LILKA_DATA_DIR;
      expect(new MemoryStorePathService().resolveDataDir(input)).toBe(join(homedir(), '.lilka', 'memory', 'users', USER_ID, 'ai-memory'));
      process.env.LILKA_DATA_DIR = 'relative-profile';
      expect(() => new MemoryStorePathService()).toThrow('absolute path');
    } finally {
      if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousData;
      if (previousMemory === undefined) delete process.env.LILKA_MEMORY_USER_ROOT;
      else process.env.LILKA_MEMORY_USER_ROOT = previousMemory;
    }
  });
  it('isolates user stores by principal and backend', () => {
    const service = new MemoryStorePathService('/tmp/lilka-memory-users');

    expect(
      service.resolveDataDir({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.USER, id: USER_ID },
      }),
    ).toBe(`/tmp/lilka-memory-users/${USER_ID}/ai-memory`);
    expect(
      service.resolveDataDir({
        backend: MemoryBackendKind.INVESTIGATIVE,
        scope: { type: MemoryStoreScopeType.USER, id: USER_ID },
      }),
    ).toBe(`/tmp/lilka-memory-users/${USER_ID}/mempalace`);
  });

  it('keeps derived project stores local and exposes the portable wiki separately', () => {
    const service = new MemoryStorePathService('/tmp/lilka-memory-users', '/tmp/lilka-memory-projects');
    const project = { id: PROJECT_ID, localFolderPath: '/tmp/projects/lilka' };

    expect(
      service.resolveDataDir({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
        project,
      }),
    ).toBe(`/tmp/lilka-memory-projects/${PROJECT_ID}/ai-memory`);
    expect(
      service.resolvePortableWikiRoot({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
        project,
      }),
    ).toBe('/tmp/projects/lilka/.agents/memories');
    expect(
      service.resolveInvestigativePortableRoot({
        backend: MemoryBackendKind.INVESTIGATIVE,
        scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
        project,
      }),
    ).toBe('/tmp/projects/lilka/.agents/memories/investigative');
  });

  it('rejects a project other than the server-selected scope', () => {
    const service = new MemoryStorePathService('/tmp/lilka-memory-users');

    expect(() =>
      service.resolveDataDir({
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
        project: { id: USER_ID, localFolderPath: '/tmp/projects/other' },
      }),
    ).toThrow('active project does not match');
  });

  it('rejects projects without an absolute configured local folder', () => {
    const service = new MemoryStorePathService('/tmp/lilka-memory-users');

    expect(() =>
      service.resolveDataDir({
        backend: MemoryBackendKind.INVESTIGATIVE,
        scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
        project: { id: PROJECT_ID, localFolderPath: '../project' },
      }),
    ).toThrow('absolute configured local folder');
  });

  it('uses a stable process key without filesystem input', () => {
    const service = new MemoryStorePathService('/tmp/lilka-memory-users');
    expect(service.processKey({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID } })).toBe(
      `operational:project:${PROJECT_ID}`,
    );
  });
});

describe('Memory store filesystem boundary', () => {
  it.each(['project', 'user'] as const)('rejects a %s store redirected through a symlink', (kind) => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-memory-boundary-'));
    try {
      const owned = join(root, 'owned');
      const outside = join(root, 'outside');
      mkdirSync(owned);
      mkdirSync(outside);
      symlinkSync(outside, join(owned, kind === 'project' ? PROJECT_ID : USER_ID), 'dir');
      const service = new MemoryStorePathService(owned, owned);
      expect(() =>
        service.resolveDataDir({
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: kind === 'project' ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER, id: kind === 'project' ? PROJECT_ID : USER_ID },
          ...(kind === 'project' ? { project: { id: PROJECT_ID, localFolderPath: owned } } : {}),
        }),
      ).toThrow('symbolic link');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
