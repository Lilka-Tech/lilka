import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import type { FileInput } from '../domain/services/cloud-project-file.service';
import { DeleteProjectFilesUseCase } from '../domain/use-cases/delete-project-files.use-case';
import { PublishProjectFilesUseCase } from '../domain/use-cases/publish-project-files.use-case';
import { PullProjectFilesUseCase } from '../domain/use-cases/pull-project-files.use-case';
import { PushProjectFilesUseCase } from '../domain/use-cases/push-project-files.use-case';
import {
  type DeleteProjectFilesInput,
  DeleteProjectFilesInputSchema,
  DeleteProjectFilesOutputSchema,
  type ProjectFileInput,
  type PublishProjectFilesInput,
  PublishProjectFilesInputSchema,
  PublishProjectFilesOutputSchema,
  type PullProjectFilesInput,
  PullProjectFilesInputSchema,
  PullProjectFilesOutputSchema,
  type PushProjectFileInput,
  PushProjectFileInputSchema,
  PushProjectFileOutputSchema,
} from './dtos/cloud-project-files.dto';

function toFileInput(input: ProjectFileInput): FileInput {
  return { path: input.path, bytes: new Uint8Array(Buffer.from(input.contentBase64, 'base64')) };
}

/**
 * tRPC surface for managed project files (CLOUD-01/05..09/13). Follows the ProjectRouter pattern:
 * currentTenant.require resolves the actor and tenant; the use-cases enforce entitlement + role and
 * a non-member is rejected with 403.
 */
@Router()
export class CloudProjectFilesRouter {
  constructor(
    @InjectPinoLogger(CloudProjectFilesRouter.name)
    private readonly logger: PinoLogger,
    private readonly publishProjectFiles: PublishProjectFilesUseCase,
    private readonly pullProjectFiles: PullProjectFilesUseCase,
    private readonly pushProjectFile: PushProjectFilesUseCase,
    private readonly deleteProjectFiles: DeleteProjectFilesUseCase,
    private readonly currentTenant: CurrentTenantContract,
  ) {}

  @Mutation({ input: PublishProjectFilesInputSchema, output: PublishProjectFilesOutputSchema })
  async publish(@Ctx() ctx: MarketplaceContextData, @Input() input: PublishProjectFilesInput) {
    this.logger.info(`Publishing project files projectId=${input.projectId}`);
    const { userId, tenantId } = await this.currentTenant.require(ctx, 'resources:write');
    const result = await this.publishProjectFiles.execute(userId, tenantId, input.projectId, input.files.map(toFileInput));
    return { files: result.files };
  }

  @Query({ input: PullProjectFilesInputSchema, output: PullProjectFilesOutputSchema })
  async pull(@Ctx() ctx: MarketplaceContextData, @Input() input: PullProjectFilesInput) {
    this.logger.info(`Pulling project files projectId=${input.projectId}`);
    const { userId, tenantId } = await this.currentTenant.require(ctx, 'resources:read');
    const files = await this.pullProjectFiles.execute(userId, tenantId, input.projectId);
    return { files };
  }

  @Mutation({ input: PushProjectFileInputSchema, output: PushProjectFileOutputSchema })
  async push(@Ctx() ctx: MarketplaceContextData, @Input() input: PushProjectFileInput) {
    this.logger.info(`Pushing project file projectId=${input.projectId} path=${input.file.path}`);
    const { userId, tenantId } = await this.currentTenant.require(ctx, 'resources:write');
    const result = await this.pushProjectFile.execute(userId, tenantId, input.projectId, toFileInput(input.file), input.baseVersion);
    return { status: result.status, version: result.version };
  }

  @Mutation({ input: DeleteProjectFilesInputSchema, output: DeleteProjectFilesOutputSchema })
  async delete(@Ctx() ctx: MarketplaceContextData, @Input() input: DeleteProjectFilesInput) {
    this.logger.info(`Deleting project files projectId=${input.projectId}`);
    const { userId, tenantId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.deleteProjectFiles.execute(userId, tenantId, input.projectId);
  }
}
