import { Injectable } from '@nestjs/common';
import { AgencyService } from '@/server/modules/lilka/agencies/domain/services/agency.service';
import { mapAgencySummary } from '../workspace-tools.mappers';
import { ToolRegistry } from '../../../../ports/tool.registry';
import { BaseWorkspaceTools } from '../workspace-tools.base';

@Injectable()
export class AgencyWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly agencyService: AgencyService,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agencies', async () => {
      const agencies = await this.agencyService.queryAgencies();
      return agencies.map(mapAgencySummary);
    });

    this.register('create_agency', async ({ name, description, outputPath }: { name: string; description: string; outputPath?: string }) => {
      const agency = await this.agencyService.createAgency({
        name,
        description,
        outputPath: outputPath || './output',
        outputFormat: 'md',
        enableDirectChat: false,
      });
      return { success: true, entity: 'agency', action: 'created', id: agency.id, name: agency.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId: agency.id } };
    });

    this.register('update_agency', async ({ id, name, description }: { id: string; name?: string; description?: string }) => {
      const agency = await this.agencyService.updateAgency({ id, name, description });
      return { success: true, entity: 'agency', action: 'updated', id: agency?.id, name: agency?.name, navigateTo: { panel: 'AGENCY_DETAIL', agencyId: id } };
    });

    this.register('delete_agency', async ({ id }: { id: string }) => {
      const agency = await this.agencyService.queryAgencyById(id);
      await this.agencyService.deleteAgency(id);
      return { success: true, entity: 'agency', action: 'deleted', id, name: agency?.name };
    });
  }
}
