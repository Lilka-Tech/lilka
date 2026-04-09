import { Injectable } from '@nestjs/common';
import { TriggerService } from '@/server/modules/lilka/triggers/domain/services/trigger.service';
import { mapTriggerSummary } from '../workspace-tools.mappers';
import { ToolRegistry } from '../../../../ports/tool.registry';
import { BaseWorkspaceTools } from '../workspace-tools.base';

@Injectable()
export class TriggerWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly triggerService: TriggerService,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_triggers', async () => {
      const triggers = await this.triggerService.queryTriggers();
      return triggers.map(mapTriggerSummary);
    });

    this.register('create_trigger', async ({ folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern }: { folderPath: string; agencyId: string; isActive?: boolean; watchForAdditions?: boolean; watchForModifications?: boolean; filePattern?: string }) => {
      const trigger = await this.triggerService.createTrigger({ type: 'file-watch', folderPath, agencyId, isActive: isActive ?? true, watchForAdditions: watchForAdditions ?? true, watchForModifications: watchForModifications ?? false, filePattern });
      return { success: true, entity: 'trigger', action: 'created', id: trigger.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } };
    });

    this.register('update_trigger', async ({ id, folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern }: { id: string; folderPath?: string; agencyId?: string; isActive?: boolean; watchForAdditions?: boolean; watchForModifications?: boolean; filePattern?: string }) => {
      const trigger = await this.triggerService.updateTrigger({ id, folderPath, agencyId, isActive, watchForAdditions, watchForModifications, filePattern });
      return { success: true, entity: 'trigger', action: 'updated', id: trigger?.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } };
    });

    this.register('delete_trigger', async ({ id }: { id: string }) => {
      await this.triggerService.deleteTrigger(id);
      return { success: true, entity: 'trigger', action: 'deleted', id };
    });
  }
}
