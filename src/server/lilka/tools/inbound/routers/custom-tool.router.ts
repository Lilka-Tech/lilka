import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CustomToolCatalogService } from '../../domain/services/custom-tool-catalog.service';
import { CustomToolRuntimeService } from '../../domain/services/custom-tool-runtime.service';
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
    return this.catalog.list(input.projectId);
  }
  @Mutation({ input: SaveCustomToolInputSchema }) saveTool(@Input() input: { projectId: string; artifact: unknown; approve: boolean }) {
    return this.catalog.saveTool(input.projectId, input.artifact, input.approve);
  }
  @Mutation({ input: SaveCustomToolPackInputSchema }) savePack(@Input() input: { projectId: string; artifact: unknown }) {
    return this.catalog.savePack(input.projectId, input.artifact);
  }
  @Mutation({ input: CustomToolSecretInputSchema }) async setSecret(@Input() input: { projectId: string; toolRef: string; name: string; value: string }) {
    await this.catalog.setSecret(input.projectId, input.toolRef, input.name, input.value);
    return { success: true };
  }
  @Mutation({ input: RemoveCustomToolSecretInputSchema }) async removeSecret(@Input() input: { projectId: string; toolRef: string; name: string }) {
    await this.catalog.removeSecret(input.projectId, input.toolRef, input.name);
    return { success: true };
  }
  @Query({ input: CustomToolSecretStatusInputSchema }) secretStatus(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.secretStatus(input.projectId, input.toolRef);
  }
  @Query({ input: CustomToolRefInputSchema }) revisions(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.listRevisions(input.projectId, input.toolRef);
  }
  @Query({ input: CustomToolRefInputSchema }) dependencies(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.dependencies(input.projectId, input.toolRef);
  }
  @Mutation({ input: CustomToolRefInputSchema }) approve(@Input() input: { projectId: string; toolRef: string }) {
    return this.catalog.approve(input.projectId, input.toolRef);
  }
  @Mutation({ input: SetCustomToolEnabledInputSchema }) setEnabled(@Input() input: { projectId: string; toolRef: string; enabled: boolean }) {
    return this.catalog.setEnabled(input.projectId, input.toolRef, input.enabled);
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
    return this.catalog.applyRevocations(input.revocations);
  }
  @Mutation({ input: DeleteCustomToolPackInputSchema }) async removePack(@Input() input: { projectId: string; packRef: string; force: boolean }) {
    await this.catalog.removePack(input.projectId, input.packRef, input.force);
    return { success: true };
  }
  @Mutation({ input: BindCustomToolMcpInputSchema }) async bindMcp(
    @Input() input: { projectId: string; toolRef: string; requirementRef: string; mcpId: string },
  ) {
    await this.catalog.bindMcp(input.projectId, input.toolRef, input.requirementRef, input.mcpId);
    return { success: true };
  }
  @Mutation({ input: DeleteCustomToolInputSchema }) async remove(@Input() input: { projectId: string; toolRef: string; force: boolean }) {
    await this.catalog.remove(input.projectId, input.toolRef, input.force);
    return { success: true };
  }
  @Mutation({ input: TestCustomToolInputSchema }) test(@Input() input: { projectId: string; toolRef: string; input: Record<string, unknown> }) {
    return this.runtime.executeByRefDetailed(input.projectId, input.toolRef, input.input);
  }
  @Query({ input: CustomToolTraceInputSchema }) traces(@Input() input: { projectId: string; toolRef: string; limit: number }) {
    return this.runtime.listTraces(input.projectId, input.toolRef, input.limit);
  }
}
