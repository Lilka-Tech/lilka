import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class AgencyWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agencies', async () => {
      const [agencies, err] = await this.queryAgenciesUseCase.execute();
      if (err) throw err;
      return (agencies ?? []).map((agency) => this.workspaceMappers.mapAgencySummary(agency));
    });

    this.register('create_agency', async ({ name, description, outputPath }: { name: string; description: string; outputPath?: string }) => {
      const [agency, err] = await this.createAgencyUseCase.execute({
        name,
        description,
        outputPath: outputPath || './output',
        outputFormat: 'md',
      });
      if (err || !agency) throw err || new Error('Failed to create agency');
      return WorkspaceToolResultHelper.build('agency', 'created', {
        id: agency.id,
        name: agency.name,
        navigateTo: { panel: 'AGENCY_DETAIL', agencyId: agency.id },
      });
    });

    this.register('update_agency', async ({ id, name, description }: { id: string; name?: string; description?: string }) => {
      const [agency, err] = await this.updateAgencyUseCase.execute({ id, name, description });
      if (err) throw err;
      return WorkspaceToolResultHelper.build('agency', 'updated', {
        id: agency?.id,
        name: agency?.name,
        navigateTo: { panel: 'AGENCY_DETAIL', agencyId: id },
      });
    });

    this.register('delete_agency', async ({ id }: { id: string }) => {
      const [agency, err] = await this.queryAgencyByIdUseCase.execute(id);
      if (err) throw err;
      await this.deleteAgencyUseCase.execute(id);
      return WorkspaceToolResultHelper.build('agency', 'deleted', {
        id,
        name: agency?.name,
      });
    });
  }
}
