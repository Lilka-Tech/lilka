import { Controller, Get, Header, Headers } from '@nestjs/common';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { RestTenantContextService } from './rest-tenant-context.service';

/** Resolves a desktop connection from authenticated API identity, never renderer claims. */
@Controller('v1/desktop')
export class DesktopSessionController {
  constructor(
    private readonly context: RestTenantContextService,
    private readonly tokens: ApiAccessTokenService,
  ) {}

  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Headers('authorization') authorization?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    // No API-key scope: a desktop connection requires an actual user session.
    const tenant = await this.context.require(authorization, tenantId, 'resources:read');
    const claims = await this.tokens.verifyAccessToken(authorization!.slice(7));
    return { principalId: claims.sub, userId: tenant.userId, tenantId: tenant.tenantId };
  }
}
