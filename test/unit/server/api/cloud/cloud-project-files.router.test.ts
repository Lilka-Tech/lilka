import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { CloudProjectFilesRouter } from '@/server/apps/coding-agents/cloud/inbound/cloud-project-files.router';

// Spec anchors: CLOUD-05 (Manager convida/sincroniza), CLOUD-06 (pull entrega versão atual),
// CLOUD-07/08 (push aceito/conflito propagado), CLOUD-09 (não-membro → 403), CLOUD-13 (delete).
// Router follows the ProjectRouter pattern: currentTenant.require resolves actor+tenant; the
// use-cases enforce role/entitlement and reject a non-member with ForbiddenException (403).

const CTX = {} as never;
const tenant = () => ({ require: mock(async () => ({ userId: 'u1', tenantId: 't1', role: 'admin' as const })) });

function router(parts: Record<string, unknown>) {
  return {
    logger: { info: () => undefined },
    currentTenant: tenant(),
    ...parts,
  } as never;
}

const b64 = (s: string) => Buffer.from(s).toString('base64');

describe('CloudProjectFilesRouter', () => {
  it('publish decodes base64 files and returns the manifest (CLOUD-01/05)', async () => {
    const execute = mock(async () => ({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 1, state: 'active' as const }] }));
    const self = router({ publishProjectFiles: { execute } });

    const result = await CloudProjectFilesRouter.prototype.publish.call(self, CTX, {
      projectId: 'p1',
      files: [{ path: 'a.txt', contentBase64: b64('x') }],
    });

    expect(result).toEqual({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 1, state: 'active' }] });
    const [userId, tenantId, projectId, files] = execute.mock.calls[0];
    expect([userId, tenantId, projectId]).toEqual(['u1', 't1', 'p1']);
    expect(files[0].path).toBe('a.txt');
    expect(new TextDecoder().decode(files[0].bytes)).toBe('x');
  });

  it('pull returns the current manifest from the source of truth (CLOUD-06)', async () => {
    const execute = mock(async () => [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 3, state: 'active' as const }]);
    const self = router({ pullProjectFiles: { execute } });

    const result = await CloudProjectFilesRouter.prototype.pull.call(self, CTX, { projectId: 'p1' });

    expect(result).toEqual({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 3, state: 'active' }] });
    expect(execute).toHaveBeenCalledWith('u1', 't1', 'p1');
  });

  it('push returns an accepted result with the new version (CLOUD-07)', async () => {
    const execute = mock(async () => ({ status: 'ok' as const, version: 2 }));
    const self = router({ pushProjectFile: { execute } });

    const result = await CloudProjectFilesRouter.prototype.push.call(self, CTX, {
      projectId: 'p1',
      file: { path: 'a.txt', contentBase64: b64('zz') },
      baseVersion: 1,
    });

    expect(result).toEqual({ status: 'ok', version: 2 });
    const [userId, tenantId, projectId, file, baseVersion] = execute.mock.calls[0];
    expect([userId, tenantId, projectId, baseVersion]).toEqual(['u1', 't1', 'p1', 1]);
    expect(new TextDecoder().decode(file.bytes)).toBe('zz');
  });

  it('push propagates a conflict result unchanged (CLOUD-08)', async () => {
    const execute = mock(async () => ({ status: 'conflict' as const, version: 5 }));
    const self = router({ pushProjectFile: { execute } });

    const result = await CloudProjectFilesRouter.prototype.push.call(self, CTX, {
      projectId: 'p1',
      file: { path: 'a.txt', contentBase64: b64('zz') },
      baseVersion: 1,
    });

    expect(result).toEqual({ status: 'conflict', version: 5 });
  });

  it('propagates a non-member 403 from the use-case on pull and never returns files (CLOUD-09)', async () => {
    const execute = mock(async () => {
      throw new ForbiddenException('Project permission denied');
    });
    const self = router({ pullProjectFiles: { execute } });

    await expect(CloudProjectFilesRouter.prototype.pull.call(self, CTX, { projectId: 'p1' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('delete returns the deleted count (CLOUD-13)', async () => {
    const execute = mock(async () => ({ deleted: 3 }));
    const self = router({ deleteProjectFiles: { execute } });

    const result = await CloudProjectFilesRouter.prototype.delete.call(self, CTX, { projectId: 'p1' });

    expect(result).toEqual({ deleted: 3 });
    expect(execute).toHaveBeenCalledWith('u1', 't1', 'p1');
  });
});
