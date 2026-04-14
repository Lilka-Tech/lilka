import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class TriggerWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_triggers', async () => {
      const triggers = await this.queryTriggersUseCase.execute();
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
        const trigger = await this.createTriggerUseCase.execute({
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
        const trigger = await this.updateTriggerUseCase.execute({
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
      await this.deleteTriggerUseCase.execute(id);
      return this.resultHelper.build('trigger', 'deleted', { id });
    });
  }
}
