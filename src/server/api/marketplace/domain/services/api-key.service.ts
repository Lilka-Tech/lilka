import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantApiKeyEntity } from '../entities/api-key.entity';
export const API_KEY_SCOPES = ['runs:create', 'runs:read', 'runs:cancel', 'endpoints:read', 'endpoints:write', 'usage:read'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];
@Injectable()
export class ApiKeyService {
  constructor(private readonly dataSource: DataSource) {}
  async create(input: { tenantId: string; name: string; scopes: ApiKeyScope[]; expiresAt?: Date | null }) {
    const secret = randomBytes(32).toString('base64url');
    const prefix = `lk_live_${randomBytes(5).toString('hex')}`;
    const token = `${prefix}.${secret}`;
    const repo = this.dataSource.getRepository(TenantApiKeyEntity);
    const key = await repo.save(
      repo.create({ ...input, prefix, secretHash: this.hash(token), expiresAt: input.expiresAt ?? null, revokedAt: null, lastUsedAt: null }),
    );
    return { key, token };
  }
  async authenticate(token: string, requiredScope: ApiKeyScope) {
    const prefix = token.split('.', 1)[0];
    if (!prefix?.startsWith('lk_live_')) throw new UnauthorizedException('Invalid API key');
    const repo = this.dataSource.getRepository(TenantApiKeyEntity);
    const candidates = await repo.findBy({ prefix });
    const hash = this.hash(token);
    const key = candidates.find((candidate) => this.safeEqual(candidate.secretHash, hash));
    if (!key || key.revokedAt || (key.expiresAt && key.expiresAt <= new Date())) throw new UnauthorizedException('Invalid or expired API key');
    if (!key.scopes.includes(requiredScope)) throw new ForbiddenException(`API key is missing scope ${requiredScope}`);
    key.lastUsedAt = new Date();
    await repo.save(key);
    return { keyId: key.id, tenantId: key.tenantId, scopes: key.scopes };
  }
  async revoke(tenantId: string, id: string) {
    await this.dataSource.getRepository(TenantApiKeyEntity).update({ tenantId, id }, { revokedAt: new Date() });
  }
  async list(tenantId: string) {
    return this.dataSource.getRepository(TenantApiKeyEntity).find({
      where: { tenantId },
      select: { id: true, tenantId: true, name: true, prefix: true, scopes: true, expiresAt: true, revokedAt: true, lastUsedAt: true, createdAt: true },
      order: { createdAt: 'DESC' },
    });
  }
  private hash(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }
  private safeEqual(left: string, right: string) {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
