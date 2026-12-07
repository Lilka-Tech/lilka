import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { TenantApiKeyEntity } from '@server/marketplace/marketplace/domain/entities/api-key.entity';
import { ApiKeyService } from '@server/marketplace/marketplace/domain/services/api-key.service';
import { DataSource } from 'typeorm';

describe('ApiKeyService', () => {
  let db: DataSource;
  let service: ApiKeyService;
  beforeEach(async () => {
    db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [TenantApiKeyEntity] }).initialize();
    service = new ApiKeyService(db);
  });
  afterEach(async () => {
    await db.destroy();
  });
  it('reveals once, stores only hash, scopes and revokes tenant-locally', async () => {
    const created = await service.create({ tenantId: 'tenant-a', name: 'CI', scopes: ['runs:create'] });
    expect(created.token.startsWith(`${created.key.prefix}.`)).toBe(true);
    expect(created.key.secretHash).not.toContain(created.token);
    await expect(service.authenticate(created.token, 'runs:create')).resolves.toMatchObject({ tenantId: 'tenant-a' });
    await expect(service.authenticate(created.token, 'runs:read')).rejects.toThrow();
    expect(JSON.stringify(await service.list('tenant-a'))).not.toContain(created.token);
    await service.revoke('tenant-a', created.key.id);
    await expect(service.authenticate(created.token, 'runs:create')).rejects.toThrow();
  });
});
