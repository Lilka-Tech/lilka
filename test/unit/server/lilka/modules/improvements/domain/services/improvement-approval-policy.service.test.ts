import { describe, expect, it, mock } from 'bun:test';
import { ImprovementApprovalPolicyService } from '@/server/lilka/improvements/domain/services/improvement-approval-policy.service';

describe('ImprovementApprovalPolicyService', () => {
  it('allows auto-apply when projectId is null (global context)', async () => {
    const service = new ImprovementApprovalPolicyService(undefined, undefined);
    const result = await service.canAutoApply(null);
    expect(result).toBe(true);
  });

  it('denies auto-apply when projectRepository is not available', async () => {
    const service = new ImprovementApprovalPolicyService(undefined, undefined);
    const result = await service.canAutoApply('some-project-id');
    expect(result).toBe(false);
  });

  it('denies auto-apply when project is not found', async () => {
    const repository = { findById: mock(async () => null) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('unknown-id');
    expect(result).toBe(false);
    expect(repository.findById).toHaveBeenCalledWith('unknown-id');
  });

  it('allows auto-apply for non-shared projects (no remoteId)', async () => {
    const project = { id: 'p-1', remoteId: null, ownerId: null };
    const repository = { findById: mock(async () => project) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('p-1');
    expect(result).toBe(true);
  });

  it('denies shared auto-apply when owner authorization service is unavailable', async () => {
    const project = { id: 'p-2', remoteId: 'remote-123', ownerId: 'user-owner' };
    const repository = { findById: mock(async () => project) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('p-2');
    expect(result).toBe(false);
  });

  it('requires server-side owner authorization for shared automatic application', async () => {
    const repository = { findById: async () => ({ id: 'p-2', remoteId: 'remote-123', ownerId: 'owner' }) };
    const resolve = mock(async () => ({}));
    const allowed = new ImprovementApprovalPolicyService(repository as never, undefined, { resolve } as never);
    expect(await allowed.canAutoApply('p-2')).toBe(true);
    expect(resolve).toHaveBeenCalledWith({ scopeType: 'project', projectId: 'p-2' }, true);
    const denied = new ImprovementApprovalPolicyService(repository as never, undefined, {
      resolve: async () => {
        throw new Error('Not owner');
      },
    } as never);
    expect(await denied.canAutoApply('p-2')).toBe(false);
  });

  it('denies auto-apply for shared projects without ownerId (safety fallback)', async () => {
    const project = { id: 'p-3', remoteId: 'remote-456', ownerId: null };
    const repository = { findById: mock(async () => project) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('p-3');
    expect(result).toBe(false);
  });
});
