import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import type { TenantPermission } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { type CurrentTenant, CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { hasTenantPermission } from '@/server/api/tenancy/domain/policies/tenant-permission.policy';
import { type ApiKeyScope, ApiKeyService } from '@/server/marketplace/marketplace/domain/services/api-key.service';

@Injectable()
export class RestTenantContextService {
  constructor(
    private readonly tokens: ApiAccessTokenService,
    private readonly tenants: CurrentTenantContract,
    private readonly apiKeys: ApiKeyService,
  ) {}

  async require(
    authorization: string | undefined,
    tenantId: string | undefined,
    permission: TenantPermission,
    apiScope: ApiKeyScope | null = null,
  ): Promise<CurrentTenant> {
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException('Bearer access token is required');
    const token = authorization.slice(7);
    if (token.startsWith('lk_live_')) {
      if (!apiScope) throw new UnauthorizedException('API keys are not accepted for this operation');
      const authenticated = await this.apiKeys.authenticate(token, apiScope);
      if (tenantId && tenantId !== authenticated.tenantId) throw new UnauthorizedException('API key cannot select another tenant');
      return { tenantId: authenticated.tenantId, userId: `api-key:${authenticated.keyId}`, role: 'member' };
    }
    const claims = await this.tokens.verifyAccessToken(token);
    const tenant = await this.tenants.require({
      userId: null,
      externalIdentity: claims.sub,
      displayName: claims.name,
      email: claims.email,
      avatarUrl: claims.picture ?? null,
      tenantId: tenantId ?? null,
    });
    if (!hasTenantPermission(tenant.role, permission)) throw new ForbiddenException('Tenant permission denied');
    return tenant;
  }
}
