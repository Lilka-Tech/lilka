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
    shares: {},
    tenants: { findMembership: mock(async () => ({ role: 'member' })) },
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
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read', 'tenant-1');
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
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read', 'tenant-1');
    expect(service.reveal).toHaveBeenCalledWith('p1', 'user-1', 's1');
    expect(result).toEqual({ value: 'super-secret' });
  });

  it('creates a secret for an authorized Manager on a Pro tenant and returns its id (SEC-01)', async () => {
    const service = { create: mock(async () => ({ id: 'new-secret' })) };
    const self = router({ service });

    const result = await ProjectSecretRouter.prototype.createProjectSecret.call(self, CTX, { projectId: 'p1', name: 'API_KEY', value: 'v' });

    expect(self.membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:write', 'tenant-1');
    expect(service.create).toHaveBeenCalledWith('p1', 'user-1', 'API_KEY', 'v', 'tenant-1');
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
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read', 'tenant-1');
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
    expect(membership.require).toHaveBeenCalledWith('user-1', 'p1', 'secrets:read', 'tenant-1');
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

describe('ProjectSecretRouter user-scoped procedures', () => {
  it('creates a user secret for a Pro member keyed on the user id', async () => {
    const service = { createScoped: mock(async () => ({ id: 'us-1' })) };
    const self = router({ service });

    const result = await ProjectSecretRouter.prototype.createUserSecret.call(self, CTX, { name: 'OPENAI_KEY', value: 'sk-x' });

    expect(self.entitlements.require).toHaveBeenCalledWith('tenant-1', 'project_secrets');
    expect(service.createScoped).toHaveBeenCalledWith({ scope: 'user', ownerId: 'user-1' }, 'user-1', 'OPENAI_KEY', 'sk-x', 'tenant-1');
    expect(result).toEqual({ id: 'us-1' });
  });

  it('blocks user-secret creation for a non-Pro member before any write (SEC-10 analog)', async () => {
    const service = { createScoped: mock(async () => ({ id: 'us-1' })) };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    await expect(ProjectSecretRouter.prototype.createUserSecret.call(self, CTX, { name: 'OPENAI_KEY', value: 'sk-x' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(service.createScoped).not.toHaveBeenCalled();
  });

  it('lists user secrets scoped to the caller, entitlement not required for read', async () => {
    const service = {
      listScoped: mock(async () => [
        {
          id: 'us-1',
          scope: 'user',
          ownerId: 'user-1',
          projectId: '',
          name: 'OPENAI_KEY',
          version: 1,
          status: 'active',
          createdAt: new Date(0),
          updatedAt: new Date(0),
        },
      ]),
    };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    const result = await ProjectSecretRouter.prototype.listUserSecrets.call(self, CTX);

    expect(entitlements.require).not.toHaveBeenCalled();
    expect(service.listScoped).toHaveBeenCalledWith({ scope: 'user', ownerId: 'user-1' });
    expect(result).toEqual([
      { id: 'us-1', name: 'OPENAI_KEY', version: 1, status: 'active', createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    ]);
  });

  it('reveals a user secret for the caller without requiring the paid capability (read preserved)', async () => {
    const service = { revealScoped: mock(async () => ({ value: 'sk-secret' })) };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    const result = await ProjectSecretRouter.prototype.revealUserSecret.call(self, CTX, { secretId: 'us-1' });

    expect(entitlements.require).not.toHaveBeenCalled();
    expect(service.revealScoped).toHaveBeenCalledWith({ scope: 'user', ownerId: 'user-1' }, 'user-1', 'us-1');
    expect(result).toEqual({ value: 'sk-secret' });
  });
});

describe('ProjectSecretRouter user_project procedures', () => {
  it('creates a user_project secret for a member scoped to the project (SEC-22, SEC-25)', async () => {
    const service = { createScoped: mock(async () => ({ id: 'up-1' })) };
    const self = router({ service });

    const result = await ProjectSecretRouter.prototype.createUserProjectSecret.call(self, CTX, { projectId: 'p1', name: 'DB_URL', value: 'v' });

    expect(self.entitlements.require).toHaveBeenCalledWith('tenant-1', 'project_secrets');
    expect(self.membership.require).toHaveBeenCalledWith('user-1', 'p1', 'project:read', 'tenant-1');
    expect(service.createScoped).toHaveBeenCalledWith({ scope: 'user_project', ownerId: 'user-1', projectId: 'p1' }, 'user-1', 'DB_URL', 'v', 'tenant-1');
    expect(result).toEqual({ id: 'up-1' });
  });

  it('denies a non-member creating a user_project secret (SEC-25)', async () => {
    const service = { createScoped: mock(async () => ({ id: 'up-1' })) };
    const membership = deniedMembership();
    const self = router({ membership, service });

    await expect(ProjectSecretRouter.prototype.createUserProjectSecret.call(self, CTX, { projectId: 'p1', name: 'DB_URL', value: 'v' })).rejects.toThrow(
      'Project permission denied',
    );
    expect(service.createScoped).not.toHaveBeenCalled();
  });

  it('blocks a non-Pro member from creating but never touches the service (SEC-26)', async () => {
    const service = { createScoped: mock(async () => ({ id: 'up-1' })) };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    await expect(ProjectSecretRouter.prototype.createUserProjectSecret.call(self, CTX, { projectId: 'p1', name: 'DB_URL', value: 'v' })).rejects.toThrow(
      'project_secrets capability requires an active paid plan',
    );
    expect(service.createScoped).not.toHaveBeenCalled();
  });

  it('reveals a user_project secret for a member without requiring the paid capability (read preserved, SEC-26)', async () => {
    const service = { revealScoped: mock(async () => ({ value: 'db-secret' })) };
    const entitlements = deniedEntitlement();
    const self = router({ entitlements, service });

    const result = await ProjectSecretRouter.prototype.revealUserProjectSecret.call(self, CTX, { projectId: 'p1', secretId: 'up-1' });

    expect(entitlements.require).not.toHaveBeenCalled();
    expect(self.membership.require).toHaveBeenCalledWith('user-1', 'p1', 'project:read', 'tenant-1');
    expect(service.revealScoped).toHaveBeenCalledWith({ scope: 'user_project', ownerId: 'user-1', projectId: 'p1' }, 'user-1', 'up-1');
    expect(result).toEqual({ value: 'db-secret' });
  });
});

describe('ProjectSecretRouter sharing procedures', () => {
  const cloudSharingDenied = () =>
    ({
      require: mock(async () => {
        throw new ForbiddenException('The cloud_sharing capability requires an active paid plan');
      }),
    }) as any;

  it('shares a secret with a tenant member when cloud_sharing is granted', async () => {
    const shares = { share: mock(async () => ({ id: 'sh-1', secretId: 'us-1', granteeUserId: 'mate-2', createdAt: new Date(0) })) };
    const self = router({ shares });

    const result = await ProjectSecretRouter.prototype.shareSecret.call(self, CTX, { secretId: 'us-1', granteeUserId: 'mate-2' });

    expect(self.entitlements.require).toHaveBeenCalledWith('tenant-1', 'cloud_sharing');
    expect(shares.share).toHaveBeenCalledWith('tenant-1', 'user-1', 'us-1', 'mate-2');
    expect(result).toEqual({ id: 'sh-1', secretId: 'us-1', granteeUserId: 'mate-2', createdAt: new Date(0).toISOString() });
  });

  it('blocks sharing for a tenant without cloud_sharing before touching the share service', async () => {
    const shares = { share: mock(async () => ({ id: 'sh-1', secretId: 'us-1', granteeUserId: 'mate-2', createdAt: new Date(0) })) };
    const entitlements = cloudSharingDenied();
    const self = router({ entitlements, shares });

    await expect(ProjectSecretRouter.prototype.shareSecret.call(self, CTX, { secretId: 'us-1', granteeUserId: 'mate-2' })).rejects.toThrow(
      'cloud_sharing capability requires an active paid plan',
    );
    expect(shares.share).not.toHaveBeenCalled();
  });

  it('reveals a shared secret for the grantee via the audited shared-reveal path', async () => {
    const shares = { revealShared: mock(async () => ({ value: 'shared-value' })) };
    const self = router({ shares });

    const result = await ProjectSecretRouter.prototype.revealSharedSecret.call(self, CTX, { secretId: 'us-1' });

    expect(shares.revealShared).toHaveBeenCalledWith('user-1', 'us-1', 'tenant-1');
    expect(result).toEqual({ value: 'shared-value' });
  });

  it('lists secrets shared with the caller (grantee view)', async () => {
    const shares = { listSharedWith: mock(async () => [{ secretId: 'us-1', grantorUserId: 'owner-9', createdAt: new Date(0) }]) };
    const self = router({
      shares,
      service: { loadById: mock(async () => ({ scope: 'user', ownerId: 'owner-9', status: 'active', name: 'API_KEY', version: 2, vaultRef: 'hidden' })) },
    });

    const result = await ProjectSecretRouter.prototype.listSecretsSharedWithMe.call(self, CTX);

    expect(shares.listSharedWith).toHaveBeenCalledWith('user-1', 'tenant-1');
    expect(result).toEqual([
      { secretId: 'us-1', grantorUserId: 'owner-9', createdAt: new Date(0).toISOString(), name: 'API_KEY', version: 2, status: 'active' },
    ]);
  });
});

it('denies a share recipient outside the selected tenant before writing a grant', async () => {
  const shares = {
    share: mock(async () => {
      throw Error('must not write');
    }),
  };
  const self = router({ shares, tenants: { findMembership: mock(async () => null) } });
  await expect(ProjectSecretRouter.prototype.shareSecret.call(self, CTX, { secretId: 's', granteeUserId: 'outsider' })).rejects.toThrow(
    'Secret recipient must belong to the selected tenant',
  );
  expect(shares.share).not.toHaveBeenCalled();
});

it('lists only active matching-owner shared metadata and never vault pointers or plaintext', async () => {
  const shares = {
    listSharedWith: mock(async () =>
      ['active', 'revoked', 'missing', 'wrong-owner'].map((secretId) => ({ secretId, grantorUserId: 'owner', createdAt: new Date(0) })),
    ),
  };
  const service = {
    loadById: mock(async (id: string) =>
      id === 'missing'
        ? null
        : {
            scope: 'user',
            ownerId: id === 'wrong-owner' ? 'other' : 'owner',
            name: 'SHARED_KEY',
            status: id === 'revoked' ? 'revoked' : 'active',
            version: 3,
            vaultRef: 'must-not-leak',
            value: 'must-not-leak',
          },
    ),
  };
  const result = await ProjectSecretRouter.prototype.listSecretsSharedWithMe.call(router({ shares, service }), CTX);
  expect(result).toEqual([
    { secretId: 'active', grantorUserId: 'owner', createdAt: new Date(0).toISOString(), name: 'SHARED_KEY', status: 'active', version: 3 },
  ]);
  expect(shares.listSharedWith).toHaveBeenCalledWith('user-1', 'tenant-1');
});

it('passes selected tenant into project authorization even when the caller owns projects in other tenants', async () => {
  const membership = {
    require: mock(async (_user: string, _project: string, _permission: string, tenant: string) => {
      if (tenant === 'tenant-1') throw new ForbiddenException('Project belongs to another tenant');
    }),
  };
  const service = { list: mock(async () => []) };
  await expect(
    ProjectSecretRouter.prototype.listProjectSecrets.call(router({ membership, service }), CTX, { projectId: 'other-tenant-project' }),
  ).rejects.toThrow('Project belongs to another tenant');
  expect(service.list).not.toHaveBeenCalled();
});
