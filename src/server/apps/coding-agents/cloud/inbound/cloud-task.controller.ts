import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { CloudProjectAuthService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-project-auth.service';
import { CloudTaskService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task.service';
import { TypeOrmCloudControlPlaneService } from '../domain/typeorm-cloud-control-plane.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/cloud/tasks')
export class CloudTaskController {
  constructor(
    private readonly cloud: TypeOrmCloudControlPlaneService,
    private readonly cloudTasks: CloudTaskService,
    private readonly context: RestTenantContextService,
    private readonly projectAuth: CloudProjectAuthService,
  ) {}

  @Get()
  async listTasks(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Query('agencyId') agencyId?: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    const tasks = agencyId ? await this.cloudTasks.listAgencyTasks(tenant.tenantId, agencyId) : await this.cloudTasks.listTenantTasks(tenant.tenantId);
    const accessible = await this.projectAuth.listMemberProjectIds(tenant.userId, tenant.tenantId);
    return {
      tasks: tasks.filter((task) => accessible.has(task.projectId)).map((task) => this.cloudTasks.toTaskPayload(task)),
    };
  }

  @Get(':taskId/comments')
  async listComments(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('taskId') taskId: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    const task = await this.cloudTasks.requireById(tenant.tenantId, taskId);
    await this.projectAuth.assertRunProjectAccess(tenant.userId, task.projectId, 'viewer', tenant.tenantId);
    const comments = await this.cloudTasks.listTaskComments(tenant.tenantId, taskId);
    return {
      comments: comments.map((comment) => this.cloudTasks.toCommentPayload(comment)),
      nextCursor: null,
    };
  }

  @Post(':taskId/comments')
  async postComment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('taskId') taskId: string,
    @Body() body: { body: string; authorName?: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    if (!body.body?.trim()) throw new BadRequestException('Comment body is required');
    const task = await this.cloudTasks.requireById(tenant.tenantId, taskId);
    await this.projectAuth.assertRunProjectAccess(tenant.userId, task.projectId, 'editor', tenant.tenantId);
    const comment = await this.cloudTasks.appendUserComment({
      tenantId: tenant.tenantId,
      taskId,
      body: body.body,
      authorName: body.authorName ?? 'Human',
    });
    return this.cloudTasks.toCommentPayload(comment);
  }

  @Post(':taskId/cancel')
  async cancel(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('taskId') taskId: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:cancel');
    return this.cloud.cancelTaskById(tenant.tenantId, tenant.userId, taskId);
  }

  @Post(':taskId/retry')
  async retry(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('taskId') taskId: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.retryTaskById(tenant.tenantId, tenant.userId, taskId);
  }
}
