import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SecretShareService } from '@/server/api/projects/domain/services/secret-share.service';

// In-tenant secret sharing: only the owner of a user-scoped secret can share/unshare it; a grantee
// can reveal it through the audited shared-reveal path; revoking the grant denies access.

const OWNER = 'owner-1';
const GRANTEE = 'mate-2';
const TENANT = 'tenant-1';
const SECRET = 'us-1';

function makeSharesRepo(seed: Array<Record<string, unknown>> = []) {
  const rows = [...seed];
  return {
    rows,
    findOneBy: mock(
      async (where: Record<string, unknown>) => rows.find((r) => r.secretId === where.secretId && r.granteeUserId === where.granteeUserId) ?? null,
    ),
    find: mock(async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((r) => (where.secretId ? r.secretId === where.secretId : r.granteeUserId === where.granteeUserId)),
    ),
    create: mock((input: Record<string, unknown>) => ({ ...input })),
    save: mock(async (input: Record<string, unknown>) => {
      rows.push(input);
      return input;
    }),
    delete: mock(async (where: Record<string, unknown>) => {
      const idx = rows.findIndex((r) => r.secretId === where.secretId && r.granteeUserId === where.granteeUserId);
      if (idx >= 0) rows.splice(idx, 1);
    }),
  } as any;
}

function makeSecrets(secret: Record<string, unknown> | null) {
  return {
    loadById: mock(async () => secret),
    revealById: mock(async () => ({ value: 'plaintext' })),
  } as any;
}

describe('SecretShareService', () => {
  it('lets the owner share a user-scoped secret with a tenant member', async () => {
    const shares = makeSharesRepo();
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    const view = await service.share(TENANT, OWNER, SECRET, GRANTEE);

    expect(view.secretId).toBe(SECRET);
    expect(view.granteeUserId).toBe(GRANTEE);
    expect(shares.save).toHaveBeenCalled();
  });

  it('denies sharing a secret the caller does not own', async () => {
    const shares = makeSharesRepo();
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: 'someone-else' });
    const service = new SecretShareService(shares, secrets);

    await expect(service.share(TENANT, OWNER, SECRET, GRANTEE)).rejects.toBeInstanceOf(ForbiddenException);
    expect(shares.save).not.toHaveBeenCalled();
  });

  it('throws NotFound when sharing a missing secret', async () => {
    const service = new SecretShareService(makeSharesRepo(), makeSecrets(null));
    await expect(service.share(TENANT, OWNER, SECRET, GRANTEE)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reveals a shared secret for an authorized grantee via the audited path', async () => {
    const shares = makeSharesRepo([{ id: 'sh-1', secretId: SECRET, tenantId: TENANT, grantorUserId: OWNER, granteeUserId: GRANTEE }]);
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    const revealed = await service.revealShared(GRANTEE, SECRET);

    expect(revealed.value).toBe('plaintext');
    expect(secrets.revealById).toHaveBeenCalledWith(SECRET, GRANTEE);
  });

  it('denies reveal when no share grant exists', async () => {
    const service = new SecretShareService(makeSharesRepo(), makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER }));
    await expect(service.revealShared(GRANTEE, SECRET)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('removes access after unshare', async () => {
    const shares = makeSharesRepo([{ id: 'sh-1', secretId: SECRET, tenantId: TENANT, grantorUserId: OWNER, granteeUserId: GRANTEE }]);
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    await service.unshare(OWNER, SECRET, GRANTEE);

    await expect(service.revealShared(GRANTEE, SECRET)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
