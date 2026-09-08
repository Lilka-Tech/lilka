import { BadRequestException, ConflictException, ForbiddenException, Inject, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CustomToolCatalogService } from '@/server/lilka/tools/application/services/custom-tool-catalog.service';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import {
  ApplyCustomToolRevocationsInputSchema,
  BindCustomToolMcpInputSchema,
  CustomToolProjectInputSchema,
  CustomToolRefInputSchema,
  CustomToolSecretInputSchema,
  CustomToolSecretStatusInputSchema,
  CustomToolTraceInputSchema,
  DeleteCustomToolInputSchema,
  DeleteCustomToolPackInputSchema,
  RemoveCustomToolSecretInputSchema,
  SaveCustomToolInputSchema,
  SaveCustomToolPackInputSchema,
  SetCustomToolEnabledInputSchema,
  TestCustomToolInputSchema,
} from '../dtos/custom-tool.dto';

@Router({ alias: 'customToolRouter' })
export class CustomToolRouter {
  constructor(
    @Inject(CustomToolCatalogService)
    private readonly catalog: CustomToolCatalogService,
    @Inject(CustomToolRuntimeService)
    private readonly runtime: CustomToolRuntimeService,
  ) {}

  @Query({ input: CustomToolProjectInputSchema }) list(@Input() input: { projectId: string }) {
    return this.catalog.list(input.projectId).catch(throwCustomToolError);
  }
  @Mutation({ input: SaveCustomToolInputSchema }) saveTool(@Input() input: { projectId: string; artifact: unknown; approve: boolean }) {
    return this.catalog.saveTool(input.projectId, input.artifact, input.approve).catch(throwCustomToolError);
  }
  @Mutation({ input: SaveCustomToolPackInputSchema }) savePack(@Input() input: { projectId: string; artifact: unknown }) {
    return this.catalog.savePack(input.projectId, input.artifact).catch(throwCustomToolError);
  }
  @Mutation({ input: CustomToolSecretInputSchema }) async setSecret(@Input() input: { projectId: string; toolRef: string; name: string; value: string }) {
    await this.catalog.setSecret(input.projectId, input.toolRef, input.name, input.value).catch(throwCustomToolError);
    return { success: true };
  }
  @Mutation({ input: RemoveCustomToolSecretInputSchema }) async removeSecret(@Input() input: { projectId: string; toolRef: string; name: string }) {
    await this.catalog.removeSecret(input.projectId, input.toolRef, input.name).catch(throwCustomToolError);
    return { success: true };
  }
  @Query({ input: CustomToolSecretStatusInputSchema }) secretStatus(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.secretStatus(input.projectId, input.toolRef).catch(throwCustomToolError);
  }
  @Query({ input: CustomToolRefInputSchema }) revisions(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.listRevisions(input.projectId, input.toolRef).catch(throwCustomToolError);
  }
  @Query({ input: CustomToolRefInputSchema }) dependencies(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.dependencies(input.projectId, input.toolRef).catch(throwCustomToolError);
  }
  @Query({ input: DeleteCustomToolPackInputSchema.omit({ force: true }) }) packDependencies(@Input() input: { projectId: string; packRef: string }) {
    return this.catalog.packDependencies(input.projectId, input.packRef).catch(throwCustomToolError);
  }
  @Mutation({ input: CustomToolRefInputSchema }) approve(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.approve(input.projectId, input.toolRef).catch(throwCustomToolError);
  }
  @Mutation({ input: SetCustomToolEnabledInputSchema }) setEnabled(@Input() input: { projectId: string; toolRef: string; enabled: boolean }) {
    return this.catalog.setEnabled(input.projectId, input.toolRef, input.enabled).catch(throwCustomToolError);
  }
  @Mutation({ input: ApplyCustomToolRevocationsInputSchema }) applyRevocations(
    @Input()
    input: {
      revocations: Array<{
        listingVersionId: string;
        artifactRef: string;
        version: string;
        digest: string;
        reason: string;
      }>;
    },
  ) {
    return this.catalog.applyRevocations(input.revocations).catch(throwCustomToolError);
  }
  @Mutation({ input: DeleteCustomToolPackInputSchema }) async removePack(@Input() input: { projectId: string; packRef: string; force: boolean }) {
    await this.catalog.removePack(input.projectId, input.packRef, input.force).catch(throwCustomToolError);
    return { success: true };
  }
  @Mutation({ input: BindCustomToolMcpInputSchema }) async bindMcp(
    @Input() input: { projectId: string; toolRef: string; requirementRef: string; mcpId: string },
  ) {
    await this.catalog.bindMcp(input.projectId, input.toolRef, input.requirementRef, input.mcpId).catch(throwCustomToolError);
    return { success: true };
  }
  @Mutation({ input: DeleteCustomToolInputSchema }) async remove(@Input() input: { projectId: string; toolRef: string; force: boolean }) {
    await this.catalog.remove(input.projectId, input.toolRef, input.force).catch(throwCustomToolError);
    return { success: true };
  }
  @Mutation({ input: TestCustomToolInputSchema }) test(@Input() input: { projectId: string; toolRef: string; input: Record<string, unknown> }) {
    return this.runtime.executeByRefDetailed(input.projectId, input.toolRef, input.input).catch(throwCustomToolError);
  }
  @Query({ input: CustomToolTraceInputSchema }) traces(@Input() input: { projectId: string; toolRef: string; limit: number }) {
    return this.runtime.listTraces(input.projectId, input.toolRef, input.limit).catch(throwCustomToolError);
  }
}

function throwCustomToolError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  throw error;
}
