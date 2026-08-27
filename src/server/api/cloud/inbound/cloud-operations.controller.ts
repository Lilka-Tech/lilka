import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { CloudOperationsService } from '../domain/services/cloud-operations.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/cloud/operations')
export class CloudOperationsController {
  constructor(
    private readonly operations: CloudOperationsService,
    private readonly context: RestTenantContextService,
  ) {}

  @Get('dead-letters')
  async list(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    return this.operations.listDeadLetters(tenant.tenantId);
  }

  @Post('dead-letters/:id/replay')
  async replay(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.operations.replayDeadLetter(tenant.tenantId, id);
  }

  @Post('dead-letters/:id/discard')
  async discard(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { reason: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.operations.discardDeadLetter(tenant.tenantId, id, body.reason);
  }
}
