import { describe, expect, it } from 'bun:test';
import { DownloadAgencyUseCase } from '@server/marketplace/agency-catalog/domain/use-cases/download-agency.use-case';

describe('unified marketplace entitlement', () => {
  it('lets a tenant purchase authorize the existing catalog download path', async () => {
    const entry = {
      id: 'entry-1',
      ref: 'agency:incident',
      version: '1.0.0',
      publisherId: 'seller-user',
      status: 'published',
      price: 1000,
      packageJson: {},
      artifactId: null,
    };
    const repository = { findById: async () => entry, incrementDownloadCount: async () => {} };
    const legacy = { hasEntitlement: async () => false, findArtifactByRefAndVersion: async () => ({ payload: { name: 'paid package' } }) };
    const marketplace = {
      requireArtifactAccess: async (tenantId: string, artifact: { ref: string }) => tenantId === 'buyer-tenant' && artifact.ref === entry.ref,
    };
    const useCase = new DownloadAgencyUseCase({ info: () => {} } as any, repository as any, legacy as any, marketplace as any);
    await expect(useCase.execute(entry.id, 'buyer-user', 'buyer-tenant')).resolves.toMatchObject({ packageJson: { name: 'paid package' } });
  });
  it('does not bypass either entitlement source when both deny access', async () => {
    const entry = {
      id: 'entry-1',
      ref: 'agency:incident',
      version: '1.0.0',
      publisherId: 'seller-user',
      status: 'published',
      price: 1000,
      packageJson: {},
      artifactId: null,
    };
    const useCase = new DownloadAgencyUseCase(
      { info: () => {} } as any,
      { findById: async () => entry } as any,
      { hasEntitlement: async () => false } as any,
      { requireArtifactAccess: async () => false } as any,
    );
    await expect(useCase.execute(entry.id, 'buyer-user', 'buyer-tenant')).rejects.toThrow();
  });
});
