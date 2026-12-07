import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { CloudDataLifecycleService } from '../domain/services/cloud-data-lifecycle.service';
import { CloudKillSwitchService, type TenantKillSwitchScope } from '../domain/services/cloud-kill-switch.service';
import { CloudOperationsService } from '../domain/services/cloud-operations.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/cloud/operations')
export class CloudOperationsController {
  constructor(
    private readonly operations: CloudOperationsService,
    private readonly killSwitches: CloudKillSwitchService,
    private readonly lifecycle: CloudDataLifecycleService,
    private readonly context: RestTenantContextService,
  ) {}

  @Get('data-export')
  async exportData(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    return this.lifecycle.exportTenant(tenant.tenantId);
  }

  @Post('data-deletion')
  async requestDeletion(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { confirmation: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    return this.lifecycle.requestDeletion(tenant.tenantId, tenant.userId, body.confirmation);
  }

  @Post('data-deletion/:id/cancel')
  async cancelDeletion(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    await this.lifecycle.cancelDeletion(tenant.tenantId, id);
    return { success: true };
  }

  @Get('kill-switches')
  async listKillSwitches(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    return this.killSwitches.list(tenant.tenantId);
  }

  @Post('kill-switches')
  async activateKillSwitch(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { scopeType: TenantKillSwitchScope; scopeId?: string; reason: string; ticket?: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    return this.killSwitches.activate({
      tenantId: tenant.tenantId,
      scopeType: body.scopeType,
      scopeId: body.scopeId ?? tenant.tenantId,
      reason: body.reason,
      ticket: body.ticket,
      actorId: tenant.userId,
    });
  }

  @Post('kill-switches/:id/lift')
  async liftKillSwitch(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:manage');
    return this.killSwitches.lift(tenant.tenantId, id, tenant.userId);
  }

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
