import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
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
          type: TriggerType.FILE_WATCH,
          folderPath,
          agencyId,
          isActive: isActive ?? true,
          watchForAdditions: watchForAdditions ?? true,
          watchForModifications: watchForModifications ?? false,
          filePattern,
        });
        return WorkspaceToolResultHelper.build('trigger', 'created', {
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
        return WorkspaceToolResultHelper.build('trigger', 'updated', {
          id: trigger?.id,
          navigateTo: { panel: 'TRIGGERS_DASHBOARD' },
        });
      },
    );

    this.register('delete_trigger', async ({ id }: { id: string }) => {
      await this.deleteTriggerUseCase.execute(id);
      return WorkspaceToolResultHelper.build('trigger', 'deleted', { id });
    });
  }
}
