import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { TriggerService } from '@/server/lilka/triggers/domain/services/trigger.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class TriggerWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly triggerService: TriggerService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_triggers', async () => {
      const triggers = await this.triggerService.queryTriggers();
      return triggers.map((trigger) => this.workspaceMappers.mapTriggerSummary(trigger));
    });

    this.register(
      'create_trigger',
      async ({
        folderPath,
        agencyId,
        isActive,
        watchForAdditions,
        watchForModifications,
        filePattern,
      }: {
        folderPath: string;
        agencyId: string;
        isActive?: boolean;
        watchForAdditions?: boolean;
        watchForModifications?: boolean;
        filePattern?: string;
      }) => {
        const trigger = await this.triggerService.createTrigger({
          type: 'file-watch',
          folderPath,
          agencyId,
          isActive: isActive ?? true,
          watchForAdditions: watchForAdditions ?? true,
          watchForModifications: watchForModifications ?? false,
          filePattern,
        });
        return this.resultHelper.build('trigger', 'created', {
          id: trigger.id,
          navigateTo: { panel: 'TRIGGERS_DASHBOARD' },
        });
      },
    );

    this.register(
      'update_trigger',
      async ({
        id,
        folderPath,
        agencyId,
        isActive,
        watchForAdditions,
        watchForModifications,
        filePattern,
      }: {
        id: string;
        folderPath?: string;
        agencyId?: string;
        isActive?: boolean;
        watchForAdditions?: boolean;
        watchForModifications?: boolean;
        filePattern?: string;
      }) => {
        const trigger = await this.triggerService.updateTrigger({
          id,
          folderPath,
          agencyId,
          isActive,
          watchForAdditions,
          watchForModifications,
          filePattern,
        });
        return this.resultHelper.build('trigger', 'updated', {
          id: trigger?.id,
          navigateTo: { panel: 'TRIGGERS_DASHBOARD' },
        });
      },
    );

    this.register('delete_trigger', async ({ id }: { id: string }) => {
      await this.triggerService.deleteTrigger(id);
      return this.resultHelper.build('trigger', 'deleted', { id });
    });
  }
}
