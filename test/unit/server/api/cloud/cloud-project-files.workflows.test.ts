import { describe, expect, it, mock, test } from 'bun:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import type { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import type { CloudProjectFileStorePort } from '@/server/apps/coding-agents/cloud/domain/cloud-project-file.port';
import type { CloudProjectFileRepository } from '@/server/apps/coding-agents/cloud/domain/repositories/cloud-project-file.repository';
import type { CloudProjectFileService, PushResult } from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-file.service';
import {
  CloudProjectSharingLifecycleService,
  type ProjectSharingStateRepository,
  type ProjectSharingStateSnapshot,
} from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-sharing-lifecycle.service';
import type { CloudProjectAuditEvent, CloudProjectAuditPort } from '@/server/apps/coding-agents/cloud/domain/use-cases/cloud-project-audit.port';
import { DeleteProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/delete-project-files.use-case';
import { PublishProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/publish-project-files.use-case';
import { PullProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/pull-project-files.use-case';
import { PushProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/push-project-files.use-case';
import { CloudProjectFilesRouter } from '@/server/apps/coding-agents/cloud/inbound/cloud-project-files.router';
import { CloudProjectAuditAdapter } from '@/server/apps/coding-agents/cloud/outbound/cloud-project-audit.adapter';
import { TypeOrmCloudProjectMembershipAdapter } from '@/server/apps/coding-agents/cloud-tasks/outbound/typeorm-cloud-project-membership.adapter';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const CTX = {} as never;
const tenant = () => ({ require: mock(async () => ({ userId: 'u1', tenantId: 't1', role: 'admin' as const })) });
const b64 = (s: string) => Buffer.from(s).toString('base64');
const bytes = (s: string) => new TextEncoder().encode(s);

function makeRouter(parts: Record<string, unknown>) {
  return {
    logger: createPinoLoggerMock(),
    currentTenant: tenant(),
    ...parts,
  } as never;
}

describe('CloudProjectFilesRouter', () => {
  it('publish decodes base64 files and returns the manifest (CLOUD-01/05)', async () => {
    const execute = mock(async () => ({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 1, state: 'active' as const }] }));
    const self = makeRouter({ publishProjectFiles: { execute } });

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
    const self = makeRouter({ pullProjectFiles: { execute } });

    const result = await CloudProjectFilesRouter.prototype.pull.call(self, CTX, { projectId: 'p1' });

    expect(result).toEqual({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 3, state: 'active' }] });
    expect(execute).toHaveBeenCalledWith('u1', 't1', 'p1');
  });

  it('push returns an accepted result with the new version (CLOUD-07)', async () => {
    const execute = mock(async () => ({ status: 'ok' as const, version: 2 }));
    const self = makeRouter({ pushProjectFile: { execute } });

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
    const self = makeRouter({ pushProjectFile: { execute } });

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
    const self = makeRouter({ pullProjectFiles: { execute } });

    await expect(CloudProjectFilesRouter.prototype.pull.call(self, CTX, { projectId: 'p1' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('delete returns the deleted count (CLOUD-13)', async () => {
    const execute = mock(async () => ({ deleted: 3 }));
    const self = makeRouter({ deleteProjectFiles: { execute } });

    const result = await CloudProjectFilesRouter.prototype.delete.call(self, CTX, { projectId: 'p1' });

    expect(result).toEqual({ deleted: 3 });
    expect(execute).toHaveBeenCalledWith('u1', 't1', 'p1');
  });
});

function auditSpy() {
  const events: CloudProjectAuditEvent[] = [];
  const audit: CloudProjectAuditPort = {
    async record(event) {
      events.push(event);
    },
  };
  return { audit, events };
}

function entitlement(allowed: boolean): EntitlementPolicy {
  return {
    require: mock(async () => {
      if (!allowed) throw new ForbiddenException('The cloud_sharing capability requires an active paid plan');
      return { capabilities: ['cloud_sharing'] } as never;
    }),
  } as unknown as EntitlementPolicy;
}

function membership(allowed: boolean): ProjectMembershipService {
  return {
    require: mock(async () => {
      if (!allowed) throw new ForbiddenException('Project permission denied');
      return { role: 'manager' as const };
    }),
  } as unknown as ProjectMembershipService;
}

describe('PublishProjectFilesUseCase', () => {
  it('denies publish when the tenant lacks the cloud_sharing capability (CLOUD-02)', async () => {
    const files = { publish: mock(async () => ({ files: [] })) } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PublishProjectFilesUseCase(entitlement(false), membership(true), files, audit);

    await expect(useCase.execute('u1', 't1', 'p1', [{ path: 'a.txt', bytes: bytes('x') }])).rejects.toBeInstanceOf(ForbiddenException);
    expect((files.publish as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('denies publish when the member lacks the project:manage role (AD-001/AD-002)', async () => {
    const files = { publish: mock(async () => ({ files: [] })) } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PublishProjectFilesUseCase(entitlement(true), membership(false), files, audit);

    await expect(useCase.execute('u1', 't1', 'p1', [{ path: 'a.txt', bytes: bytes('x') }])).rejects.toBeInstanceOf(ForbiddenException);
    expect((files.publish as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('rejects a publish that includes a secret file and never writes it (CLOUD-04)', async () => {
    const files = { publish: mock(async () => ({ files: [] })) } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PublishProjectFilesUseCase(entitlement(true), membership(true), files, audit);

    await expect(useCase.execute('u1', 't1', 'p1', [{ path: '.env', bytes: bytes('SECRET=1') }])).rejects.toBeInstanceOf(BadRequestException);
    expect((files.publish as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('publishes and records a cloud_project.published audit event (CLOUD-01/14)', async () => {
    const files = {
      publish: mock(async () => ({ files: [{ path: 'a.txt', checksum: 'sha256:a', size: 1, version: 1, state: 'active' as const }] })),
    } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PublishProjectFilesUseCase(entitlement(true), membership(true), files, audit);

    const result = await useCase.execute('u1', 't1', 'p1', [{ path: 'a.txt', bytes: bytes('x') }]);

    expect(result.files).toHaveLength(1);
    expect(events).toEqual([{ tenantId: 't1', projectId: 'p1', actorId: 'u1', action: 'cloud_project.published', details: { files: 1 } }]);
  });
});

describe('PushProjectFilesUseCase', () => {
  it('denies push after losing cloud_sharing even when project membership still permits writes (CLOUD-10)', async () => {
    const files = { push: mock(async () => ({ status: 'ok', version: 2 }) as PushResult) } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PushProjectFilesUseCase(membership(true), files, audit, entitlement(false));

    await expect(useCase.execute('u1', 't1', 'p1', { path: 'a.txt', bytes: bytes('x') }, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect((files.push as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it('denies push when the member lacks the resources:write role (CLOUD-09/AD-002)', async () => {
    const files = { push: mock(async () => ({ status: 'ok', version: 2 }) as PushResult) } as unknown as CloudProjectFileService;
    const { audit, events } = auditSpy();
    const useCase = new PushProjectFilesUseCase(membership(false), files, audit, entitlement(true));

    await expect(useCase.execute('u1', 't1', 'p1', { path: 'a.txt', bytes: bytes('x') }, 1)).rejects.toBeInstanceOf(ForbiddenException);
    expect((files.push as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('records push_accepted on an accepted write and push_conflict on a stale base (CLOUD-07/08/14)', async () => {
    const accepted = { push: mock(async () => ({ status: 'ok', version: 2 }) as PushResult) } as unknown as CloudProjectFileService;
    const acceptedAudit = auditSpy();
    const acceptedUseCase = new PushProjectFilesUseCase(membership(true), accepted, acceptedAudit.audit, entitlement(true));
    const acceptedResult = await acceptedUseCase.execute('u1', 't1', 'p1', { path: 'a.txt', bytes: bytes('x') }, 1);

    expect(acceptedResult).toEqual({ status: 'ok', version: 2 });
    expect(acceptedAudit.events[0]).toMatchObject({ action: 'cloud_project.push_accepted', details: { path: 'a.txt', baseVersion: 1, version: 2 } });

    const conflicted = { push: mock(async () => ({ status: 'conflict', version: 5 }) as PushResult) } as unknown as CloudProjectFileService;
    const conflictAudit = auditSpy();
    const conflictUseCase = new PushProjectFilesUseCase(membership(true), conflicted, conflictAudit.audit, entitlement(true));
    const conflictResult = await conflictUseCase.execute('u1', 't1', 'p1', { path: 'a.txt', bytes: bytes('x') }, 1);

    expect(conflictResult).toEqual({ status: 'conflict', version: 5 });
    expect(conflictAudit.events[0]).toMatchObject({ action: 'cloud_project.push_conflict', details: { path: 'a.txt', baseVersion: 1, version: 5 } });
  });
});

describe('DeleteProjectFilesUseCase & PullProjectFilesUseCase', () => {
  it('denies delete when the member lacks the project:manage role (CLOUD-13/AD-002)', async () => {
    const repository = { listByProject: mock(async () => []), deleteAllByProject: mock(async () => {}) } as unknown as CloudProjectFileRepository;
    const store = { delete: mock(async () => {}) } as unknown as CloudProjectFileStorePort;
    const { audit, events } = auditSpy();
    const useCase = new DeleteProjectFilesUseCase(membership(false), repository, store, audit);

    await expect(useCase.execute('u1', 't1', 'p1')).rejects.toBeInstanceOf(ForbiddenException);
    expect((repository.deleteAllByProject as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it('deletes blobs and rows and records a cloud_project.deleted audit event (CLOUD-13/14)', async () => {
    const repository = {
      listByProject: mock(async () => [{ objectKey: 'k1' }, { objectKey: 'k2' }]),
      deleteAllByProject: mock(async () => {}),
    } as unknown as CloudProjectFileRepository;
    const store = { delete: mock(async () => {}) } as unknown as CloudProjectFileStorePort;
    const { audit, events } = auditSpy();
    const useCase = new DeleteProjectFilesUseCase(membership(true), repository, store, audit);

    const result = await useCase.execute('u1', 't1', 'p1');

    expect(result).toEqual({ deleted: 2 });
    expect((store.delete as ReturnType<typeof mock>).mock.calls).toEqual([
      ['k1', 't1'],
      ['k2', 't1'],
    ]);
    expect((repository.deleteAllByProject as ReturnType<typeof mock>).mock.calls).toHaveLength(1);
    expect(events).toEqual([{ tenantId: 't1', projectId: 'p1', actorId: 'u1', action: 'cloud_project.deleted', details: { files: 2 } }]);
  });

  it('keeps project reads available to members independently of the paid write entitlement', async () => {
    const manifest = [{ path: 'a.txt', version: 3, checksum: 'sha256:a', size: 4, state: 'active' }];
    const files = { pull: async () => manifest } as unknown as CloudProjectFileService;
    const useCase = new PullProjectFilesUseCase(membership(true), files);
    expect(await useCase.execute('u1', 't1', 'p1')).toEqual(manifest);
  });
});

describe('CloudProjectSharingLifecycleService', () => {
  const DAY = 24 * 60 * 60 * 1000;

  function buildLifecycleService() {
    const store = new Map<string, ProjectSharingStateSnapshot>();
    const repo: ProjectSharingStateRepository = {
      async find(projectId) {
        return store.get(projectId) ?? null;
      },
      async upsert(state) {
        store.set(state.projectId, state);
        return state;
      },
    };
    return { service: new CloudProjectSharingLifecycleService(repo), store };
  }

  it('enterReadOnly marks read_only and sets retentionEndsAt 30 days out by default (CLOUD-10)', async () => {
    const { service } = buildLifecycleService();
    const at = new Date('2026-01-01T00:00:00.000Z');

    const state = await service.enterReadOnly('p1', 't1', 'downgrade', at);

    expect(state.status).toBe('read_only');
    expect(state.readOnlySince).toEqual(at);
    expect(state.retentionEndsAt).toEqual(new Date(at.getTime() + 30 * DAY));
  });

  it('does not archive while within the retention window; state stays read_only (CLOUD-11)', async () => {
    const { service, store } = buildLifecycleService();
    const at = new Date('2026-01-01T00:00:00.000Z');
    await service.enterReadOnly('p1', 't1', 'downgrade', at);

    const archived = await service.archiveIfRetentionElapsed('p1', new Date(at.getTime() + 10 * DAY));

    expect(archived).toBe(false);
    expect(store.get('p1')?.status).toBe('read_only');
  });

  it('archives once the retention window has elapsed (CLOUD-12)', async () => {
    const { service, store } = buildLifecycleService();
    const at = new Date('2026-01-01T00:00:00.000Z');
    await service.enterReadOnly('p1', 't1', 'expired', at);

    const archived = await service.archiveIfRetentionElapsed('p1', new Date(at.getTime() + 31 * DAY));

    expect(archived).toBe(true);
    expect(store.get('p1')?.status).toBe('archived');
  });
});

describe('CloudProjectAuditAdapter & TypeOrmCloudProjectMembershipAdapter', () => {
  test('cloud audit persists the tenant, actor, action and project details as bound parameters', async () => {
    const query = mock(async (_sql: string, _parameters: unknown[]) => []);
    const adapter = new CloudProjectAuditAdapter({ query } as never);
    await adapter.record({ tenantId: 'tenant', actorId: 'user', projectId: 'project', action: 'cloud_project.published', details: { files: 3 } });
    expect(query.mock.calls[0]?.[0]).toContain('INSERT INTO cloud_audit_event');
    expect(query.mock.calls[0]?.[1]).toEqual(['tenant', 'cloud_project.published', 'user', JSON.stringify({ projectId: 'project', files: 3 })]);
  });

  test('cloud audit persistence errors reject the calling operation', async () => {
    const failure = new Error('audit storage unavailable');
    const adapter = new CloudProjectAuditAdapter({
      query: async () => {
        throw failure;
      },
    } as never);
    await expect(adapter.record({ tenantId: 'tenant', actorId: 'user', projectId: 'project', action: 'cloud_project.deleted', details: {} })).rejects.toBe(
      failure,
    );
  });

  test('cloud viewer/editor requirements map to canonical manager/non_manager roles', async () => {
    const projectId = '00000000-0000-4000-8000-000000000001';
    let role = 'manager';
    const membershipAdapter = new TypeOrmCloudProjectMembershipAdapter({
      findById: async (_id: string, tenantId: string) => (tenantId === 'tenant' ? { id: projectId } : null),
      findMember: async () => ({ role }),
    } as any);
    await membershipAdapter.assertProjectMember('user', projectId, 'editor', 'tenant');
    await membershipAdapter.assertProjectMember('user', projectId, 'viewer', 'tenant');
    role = 'non_manager';
    await membershipAdapter.assertProjectMember('user', projectId, 'viewer', 'tenant');
    await expect(membershipAdapter.assertProjectMember('user', projectId, 'editor', 'tenant')).rejects.toThrow('Insufficient project role');
    role = 'unknown';
    await expect(membershipAdapter.assertProjectMember('user', projectId, 'viewer', 'tenant')).rejects.toThrow('Insufficient project role');
    role = 'manager';
    await expect(membershipAdapter.assertProjectMember('user', projectId, 'editor', 'foreign')).rejects.toThrow('Project not found');
  });
});
