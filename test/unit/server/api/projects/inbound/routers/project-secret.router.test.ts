import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { ProjectSecretRouter } from '@/server/api/projects/inbound/routers/project-secret.router';

// Spec anchors:
// SEC-05 — Non-Manager negado em qualquer via; nunca retorna plaintext.
// SEC-10 — tenant sem plano Pro bloqueado em create/edit/revoke; leitura preservada.
// SEC-11 — downgrade preserva secrets read-only: leitura (list/reveal) segue funcionando com papel;
//          escrita (create/revoke) fica bloqueada pela ausência do entitlement (AD-011).
// SEC-01 — reveal retorna valor apenas para Manager autorizado.

const CTX = {} as never;
const gatedTenant = () => ({ require: mock(async () => ({ userId: 'user-1', tenantId: 'tenant-1', role: 'admin' })) });
const grantedEntitlement = () => ({ require: mock(async () => ({ capabilities: ['project_secrets'] })) });
const deniedEntitlement = () =>
  ({
    require: mock(async () => {
      throw new ForbiddenException('The project_secrets capability requires an active paid plan');
    }),
  }) as any;
const managerMembership = () => ({ require: mock(async () => ({ role: 'manager' as const })) });
const deniedMembership = () =>
  ({
    require: mock(async () => {
      throw new ForbiddenException('Project permission denied');
    }),
  }) as any;

function router(parts: Record<string, unknown>) {
  return {
    currentTenant: gatedTenant(),
    entitlements: grantedEntitlement(),
    membership: managerMembership(),
    ...parts,
  } as any;
}

describe('ProjectSecretRouter gating and authorization', () => {
  it('denies a Non-Manager on reveal and never produces plaintext (SEC-05)', async () => {
    const service = { reveal: mock(async () => ({ value: 'PLAINTEXT' })) };
    const membership = deniedMembership();
    const self = router({ membership, service });

    await expect(ProjectSecretRouter.prototype.revealProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 's1' })).rejects.toThrow(
      'Project permission denied',
    );
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read');
    expect(service.reveal).not.toHaveBeenCalled();
  });

  it('denies a Non-Manager on create and never touches the service (SEC-05)', async () => {
    const service = { create: mock(async () => ({ id: 'x' })) };
    const membership = deniedMembership();
    const self = router({ membership, service });

    await expect(ProjectSecretRouter.prototype.createProjectSecret.call(self, CTX, { projectId: 'p1', name: 'API_KEY', value: 'v' })).rejects.toThrow(
      'Project permission denied',
    );
    expect(service.create).not.toHaveBeenCalled();
  });

  it('blocks create for a non-Pro tenant before any authorization or write (SEC-10)', async () => {
    const service = { create: mock(async () => ({ id: 'x' })) };
    const entitlements = deniedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    await expect(ProjectSecretRouter.prototype.createProjectSecret.call(self, CTX, { projectId: 'p1', name: 'API_KEY', value: 'v' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(entitlements.require).toHaveBeenCalledWith('tenant-1', 'project_secrets');
    expect(membership.require).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });

  it('blocks revoke for a non-Pro tenant (SEC-10)', async () => {
    const service = { revoke: mock(async () => undefined) };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    await expect(ProjectSecretRouter.prototype.revokeProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 's1' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(service.revoke).not.toHaveBeenCalled();
  });

  it('returns the value for an authorized Manager on reveal via the role gate only (SEC-01)', async () => {
    const service = { reveal: mock(async () => ({ value: 'super-secret' })) };
    const entitlements = grantedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    const result = await ProjectSecretRouter.prototype.revealProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 's1' });

    // Read authorizes on the role permission alone; the paid capability is never required (AD-011).
    expect(entitlements.require).not.toHaveBeenCalled();
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read');
    expect(service.reveal).toHaveBeenCalledWith('p1', 'user-1', 's1');
    expect(result).toEqual({ value: 'super-secret' });
  });

  it('creates a secret for an authorized Manager on a Pro tenant and returns its id (SEC-01)', async () => {
    const service = { create: mock(async () => ({ id: 'new-secret' })) };
    const self = router({ service });

    const result = await ProjectSecretRouter.prototype.createProjectSecret.call(self, CTX, { projectId: 'p1', name: 'API_KEY', value: 'v' });

    expect(self.membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:write');
    expect(service.create).toHaveBeenCalledWith('p1', 'user-1', 'API_KEY', 'v');
    expect(result).toEqual({ id: 'new-secret' });
  });

  // SEC-11: on downgrade the tenant loses the project_secrets entitlement (entitlements.require
  // throws), yet a Manager must keep read-only access — list and reveal still return data.
  it('lets a downgraded (non-Pro) Manager still list secrets — read is not entitlement-gated (SEC-11)', async () => {
    const service = {
      list: mock(async () => [{ id: 's1', projectId: 'p1', name: 'API_KEY', version: 1, status: 'active', createdAt: new Date(0), updatedAt: new Date(0) }]),
    };
    const entitlements = deniedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    const result = await ProjectSecretRouter.prototype.listProjectSecrets.call(self, CTX, { projectId: 'p1' });

    expect(entitlements.require).not.toHaveBeenCalled();
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read');
    expect(result).toEqual([
      { id: 's1', projectId: 'p1', name: 'API_KEY', version: 1, status: 'active', createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    ]);
  });

  it('lets a downgraded (non-Pro) Manager still reveal a secret value — read is not entitlement-gated (SEC-11)', async () => {
    const service = { reveal: mock(async () => ({ value: 'preserved-secret' })) };
    const entitlements = deniedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    const result = await ProjectSecretRouter.prototype.revealProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 's1' });

    expect(entitlements.require).not.toHaveBeenCalled();
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read');
    expect(service.reveal).toHaveBeenCalledWith('p1', 'user-1', 's1');
    expect(result).toEqual({ value: 'preserved-secret' });
  });

  it('blocks the same downgraded Manager from creating a secret — write stays entitlement-gated (SEC-11)', async () => {
    const service = { create: mock(async () => ({ id: 'x' })) };
    const entitlements = deniedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    await expect(ProjectSecretRouter.prototype.createProjectSecret.call(self, CTX, { projectId: 'p1', name: 'API_KEY', value: 'v' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(service.create).not.toHaveBeenCalled();
  });

  it('blocks the same downgraded Manager from revoking a secret — write stays entitlement-gated (SEC-11)', async () => {
    const service = { revoke: mock(async () => undefined) };
    const entitlements = deniedEntitlement();
    const membership = managerMembership();
    const self = router({ entitlements, membership, service });

    await expect(ProjectSecretRouter.prototype.revokeProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 's1' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(service.revoke).not.toHaveBeenCalled();
  });
});
