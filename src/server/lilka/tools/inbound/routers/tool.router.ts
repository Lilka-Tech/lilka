import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { CapabilityCatalogResponseSchema, QueryCapabilityCatalogInput } from '@/server/lilka/tools/inbound/dtos/capability-catalog.dto';
import {
  type CloneAllGlobalToolsInput,
  CloneAllGlobalToolsInputSchema,
  CloneAllGlobalToolsResponseSchema,
  type DeleteScopedToolInput,
  DeleteScopedToolInputSchema,
  type DeleteToolPackInput,
  DeleteToolPackInputSchema,
  DotAgentsSdkTypesResponseSchema,
  type InstallOfficialPackInput,
  InstallOfficialPackInputSchema,
  type LinkGlobalPackInput,
  LinkGlobalPackInputSchema,
  type LinkGlobalToolInput,
  LinkGlobalToolInputSchema,
  ListOfficialPacksInputSchema,
  type ListProjectToolsInput,
  ListProjectToolsInputSchema,
  type ListScopedToolsInput,
  ListScopedToolsInputSchema,
  OfficialPacksSchema,
  RestoreDefaultToolsInputSchema,
  RestoreDefaultToolsResponseSchema,
  type SaveToolPackSourceInput,
  SaveToolPackSourceInputSchema,
  type SaveToolSourceInput,
  SaveToolSourceInputSchema,
  ScopedDotAgentsToolPackSchema,
  ScopedDotAgentsToolSchema,
  ScopedDotAgentsToolsSchema,
  type UninstallToolPackInput,
  UninstallToolPackInputSchema,
  type UpdateDotAgentsToolModelsInput,
  UpdateDotAgentsToolModelsInputSchema,
} from '@/server/lilka/tools/inbound/dtos/dotagents-tool.dto';
import { QueryToolByIdInput, ToolListResponseSchema, ToolResponseSchema } from '@/server/lilka/tools/inbound/dtos/tool.dto';
import { toToolListResponse, toToolResponse } from '@/server/lilka/tools/inbound/formatters/tool-response.formatter';
import { readDotAgentsSdkSources } from '@/server/shared/dotagents';
import { QueryToolByIdUseCase } from '../../domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';

@Router()
export class ToolRouter {
  constructor(
    @InjectPinoLogger(ToolRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly queryToolByIdUseCase: QueryToolByIdUseCase,
    private readonly capabilityCatalog: CapabilityCatalogService,
    private readonly dotAgentsTools: DotAgentsToolFilesService,
  ) {}

  @Query({
    output: ToolListResponseSchema,
  })
  async queryTools() {
    this.logger.info('input={}');

    const tools = await this.queryToolsUseCase.execute();

    this.logger.debug(`completed count=${tools.length}`);
    return toToolListResponse(tools);
  }

  @Query({
    input: QueryToolByIdInput,
    output: ToolResponseSchema.nullable(),
  })
  async queryToolById(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);

    const tool = await this.queryToolByIdUseCase.execute(id);

    this.logger.debug(`completed found=${Boolean(tool)}`);
    return tool ? toToolResponse(tool) : null;
  }

  @Query({ input: ListScopedToolsInputSchema, output: ScopedDotAgentsToolsSchema })
  async listScopedTools(@Input() input: ListScopedToolsInput) {
    return this.dotAgentsTools.list(input.projectId ?? null);
  }

  @Query({ output: ScopedDotAgentsToolsSchema })
  async listGlobalToolCatalog() {
    return this.dotAgentsTools.listGlobalCatalog();
  }

  @Query({ input: ListProjectToolsInputSchema, output: ScopedDotAgentsToolsSchema })
  async listProjectTools(@Input() input: ListProjectToolsInput) {
    return this.dotAgentsTools.listProjectTools(input.projectId);
  }

  @Query({ output: DotAgentsSdkTypesResponseSchema })
  async getDotAgentsSdkTypes() {
    const [files, catalog] = await Promise.all([readDotAgentsSdkSources(), this.dotAgentsTools.listGlobalCatalog()]);
    const globalTools = catalog.tools.map((tool) => ({
      alias: `@agents/tools/${tool.packSlug}/${tool.slug}`,
      packSlug: tool.packSlug,
      slug: tool.slug,
    }));
    return { files, globalTools };
  }

  @Query({ input: ListOfficialPacksInputSchema, output: OfficialPacksSchema })
  async listOfficialPacks(@Input() input: { projectId?: string | null }) {
    return this.dotAgentsTools.listOfficialPacks(input.projectId ?? null);
  }

  @Mutation({ input: SaveToolSourceInputSchema, output: ScopedDotAgentsToolSchema })
  async saveToolSource(@Input() input: SaveToolSourceInput) {
    return this.dotAgentsTools.saveToolSource({
      scope: input.scope,
      projectId: input.projectId ?? null,
      slug: input.slug,
      packSlug: input.packSlug,
      source: input.source,
      extraFiles: input.extraFiles,
      removeSourceFiles: input.removeSourceFiles,
    });
  }

  @Mutation({ input: LinkGlobalToolInputSchema, output: ScopedDotAgentsToolSchema })
  async linkGlobalTool(@Input() input: LinkGlobalToolInput) {
    return this.dotAgentsTools.linkGlobalTool(input);
  }

  @Mutation({ input: LinkGlobalPackInputSchema, output: ScopedDotAgentsToolPackSchema })
  async linkGlobalPack(@Input() input: LinkGlobalPackInput) {
    return this.dotAgentsTools.linkGlobalPack(input);
  }

  @Mutation({ input: CloneAllGlobalToolsInputSchema, output: CloneAllGlobalToolsResponseSchema })
  async cloneAllGlobalToolsToProject(@Input() input: CloneAllGlobalToolsInput) {
    return this.dotAgentsTools.cloneAllGlobalToolsToProject(input);
  }

  @Mutation({ input: DeleteScopedToolInputSchema, output: z.boolean() })
  async deleteScopedTool(@Input() input: DeleteScopedToolInput) {
    await this.dotAgentsTools.deleteTool({
      scope: input.scope,
      projectId: input.projectId ?? null,
      slug: input.slug,
      packSlug: input.packSlug,
    });
    return true;
  }

  @Mutation({ input: SaveToolPackSourceInputSchema, output: ScopedDotAgentsToolPackSchema })
  async saveToolPackSource(@Input() input: SaveToolPackSourceInput) {
    return this.dotAgentsTools.savePackSource({
      scope: input.scope,
      projectId: input.projectId ?? null,
      slug: input.slug,
      source: input.source,
    });
  }

  @Mutation({ input: UpdateDotAgentsToolModelsInputSchema, output: z.object({ updated: z.boolean() }) })
  async updateDotAgentsToolModels(@Input() input: UpdateDotAgentsToolModelsInput) {
    return this.dotAgentsTools.updateToolModels({
      scope: input.scope,
      projectId: input.projectId ?? null,
      packSlug: input.packSlug,
      toolSlug: input.toolSlug ?? null,
      models: input.models,
    });
  }

  @Mutation({ input: DeleteToolPackInputSchema, output: z.boolean() })
  async deleteToolPack(@Input() input: DeleteToolPackInput) {
    await this.dotAgentsTools.deletePack({ scope: input.scope, projectId: input.projectId ?? null, slug: input.slug });
    return true;
  }

  @Mutation({ input: InstallOfficialPackInputSchema, output: z.object({ installed: z.boolean() }) })
  async installOfficialPack(@Input() input: InstallOfficialPackInput) {
    return this.dotAgentsTools.installOfficialPack({ packSlug: input.packSlug, scope: input.scope, projectId: input.projectId ?? null });
  }

  @Mutation({ input: UninstallToolPackInputSchema, output: z.boolean() })
  async uninstallToolPack(@Input() input: UninstallToolPackInput) {
    await this.dotAgentsTools.deletePack({ scope: input.scope, projectId: input.projectId ?? null, slug: input.packSlug });
    return true;
  }

  @Mutation({ input: RestoreDefaultToolsInputSchema, output: RestoreDefaultToolsResponseSchema })
  async restoreDefaultTools() {
    return this.dotAgentsTools.restoreDefaults();
  }

  @Query({ input: QueryCapabilityCatalogInput, output: CapabilityCatalogResponseSchema })
  async queryCapabilityCatalog(
    @Input() input: {
      agentId: string;
      projectId?: string;
      currentDepth?: number;
      maxDepth?: number;
      subagentRole?: 'team-leader' | 'worker';
      agencyExecutionPreview?: 'handoff' | 'task_terminal' | 'subagency_terminal' | 'parallel_branch';
    },
  ) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const capabilities = await this.capabilityCatalog.query(input);
    this.logger.debug(`completed count=${capabilities.length}`);
    return capabilities;
  }
}
