import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { AgencyService } from '@/server/lilka/agencies/domain/services/agency.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class AgencyWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly agencyService: AgencyService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agencies', async () => {
      const agencies = await this.agencyService.queryAgencies();
      return agencies.map((agency) => this.workspaceMappers.mapAgencySummary(agency));
    });

    this.register(
      'create_agency',
      async ({
        name,
        description,
        outputPath,
      }: {
        name: string;
        description: string;
        outputPath?: string;
      }) => {
        const agency = await this.agencyService.createAgency({
          name,
          description,
          outputPath: outputPath || './output',
          outputFormat: 'md',
          enableDirectChat: false,
        });
        return this.resultHelper.build('agency', 'created', {
          id: agency.id,
          name: agency.name,
          navigateTo: { panel: 'AGENCY_DETAIL', agencyId: agency.id },
        });
      },
    );

    this.register(
      'update_agency',
      async ({ id, name, description }: { id: string; name?: string; description?: string }) => {
        const agency = await this.agencyService.updateAgency({ id, name, description });
        return this.resultHelper.build('agency', 'updated', {
          id: agency?.id,
          name: agency?.name,
          navigateTo: { panel: 'AGENCY_DETAIL', agencyId: id },
        });
      },
    );

    this.register('delete_agency', async ({ id }: { id: string }) => {
      const agency = await this.agencyService.queryAgencyById(id);
      await this.agencyService.deleteAgency(id);
      return this.resultHelper.build('agency', 'deleted', {
        id,
        name: agency?.name,
      });
    });
  }
}
