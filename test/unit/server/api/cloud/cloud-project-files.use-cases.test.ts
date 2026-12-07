import { describe, expect, it, mock } from 'bun:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import type { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import type { CloudProjectFileStorePort } from '@/server/apps/coding-agents/cloud/domain/cloud-project-file.port';
import type { CloudProjectFileRepository } from '@/server/apps/coding-agents/cloud/domain/repositories/cloud-project-file.repository';
import type { CloudProjectFileService, PushResult } from '@/server/apps/coding-agents/cloud/domain/services/cloud-project-file.service';
import type { CloudProjectAuditEvent, CloudProjectAuditPort } from '@/server/apps/coding-agents/cloud/domain/use-cases/cloud-project-audit.port';
import { DeleteProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/delete-project-files.use-case';
import { PublishProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/publish-project-files.use-case';
import { PullProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/pull-project-files.use-case';
import { PushProjectFilesUseCase } from '@/server/apps/coding-agents/cloud/domain/use-cases/push-project-files.use-case';

// Spec anchors: CLOUD-02 (publish exige Pro), CLOUD-04 (secrets nunca como arquivo),
// CLOUD-07/08 (push aceito/conflito), CLOUD-13 (delete pelo Manager), CLOUD-14 (auditoria),
// AD-001/AD-002 (enforcement de papel Manager/Non-Manager por ação).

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

const bytes = (s: string) => new TextEncoder().encode(s);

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

describe('DeleteProjectFilesUseCase', () => {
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
});

it('keeps project reads available to members independently of the paid write entitlement', async () => {
  const manifest = [{ path: 'a.txt', version: 3, checksum: 'sha256:a', size: 4, state: 'active' }];
  const files = { pull: async () => manifest } as unknown as CloudProjectFileService;
  const useCase = new PullProjectFilesUseCase(membership(true), files);
  expect(await useCase.execute('u1', 't1', 'p1')).toEqual(manifest);
});
