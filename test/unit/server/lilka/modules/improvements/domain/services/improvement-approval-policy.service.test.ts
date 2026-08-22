import { describe, expect, it, mock } from 'bun:test';
import { ImprovementApprovalPolicyService } from '@/server/lilka/improvements/domain/services/improvement-approval-policy.service';

describe('ImprovementApprovalPolicyService', () => {
  it('allows auto-apply when projectId is null (global context)', async () => {
    const service = new ImprovementApprovalPolicyService(undefined, undefined);
    const result = await service.canAutoApply(null);
    expect(result).toBe(true);
  });

  it('allows auto-apply when projectRepository is not available', async () => {
    const service = new ImprovementApprovalPolicyService(undefined, undefined);
    const result = await service.canAutoApply('some-project-id');
    expect(result).toBe(true);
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

  it('allows auto-apply for shared projects with ownerId set', async () => {
    const project = { id: 'p-2', remoteId: 'remote-123', ownerId: 'user-owner' };
    const repository = { findById: mock(async () => project) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('p-2');
    expect(result).toBe(true);
  });

  it('denies auto-apply for shared projects without ownerId (safety fallback)', async () => {
    const project = { id: 'p-3', remoteId: 'remote-456', ownerId: null };
    const repository = { findById: mock(async () => project) } as any;
    const service = new ImprovementApprovalPolicyService(repository, undefined);
    const result = await service.canAutoApply('p-3');
    expect(result).toBe(false);
  });
});
