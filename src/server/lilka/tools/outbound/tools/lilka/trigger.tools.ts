import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const TRIGGER_WORKSPACE_TOOL_NAMES = ['list_triggers', 'create_trigger', 'update_trigger', 'delete_trigger'] as const;

@Injectable()
export class TriggerTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_triggers',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve a list of all active and inactive filesystem triggers. ' +
          'Triggers bridge the gap between your local environment and Lilka by monitoring specific folders for file events (additions or modifications) ' +
          'and automatically launching a predefined agency in response.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const triggers = await this.queryTriggersUseCase.execute();
          return triggers.map((trigger) => this.workspaceMappers.mapTriggerSummary(trigger));
        },
      },
      {
        name: 'create_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Set up a new filesystem watcher trigger. ' +
          'Automates workflow execution by monitoring a target directory. ' +
          'When a file matching the optional glob pattern is detected, the specified agency is triggered with the file path as context. ' +
          'Ideal for "Hot Folders" where you drop files for automatic processing (e.g., dropping a PDF to trigger a summary agency).',
        parametersSchema: {
          type: 'object',
          properties: {
            folderPath: { type: 'string', description: 'The absolute or relative path of the directory to monitor.' },
            agencyId: { type: 'string', description: 'The unique ID of the agency to execute upon event detection.' },
            isActive: { type: 'boolean', description: 'Initial state of the trigger. Defaults to true.' },
            watchForAdditions: { type: 'boolean', description: 'Trigger when new files are created/moved in. Defaults to true.' },
            watchForModifications: { type: 'boolean', description: 'Trigger when existing files are updated. Defaults to false.' },
            filePattern: { type: 'string', description: 'Glob filter to ignore irrelevant files (e.g., "*.md", "src/**/*.ts").' },
          },
          required: ['folderPath', 'agencyId'],
        },
        execute: async ({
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
      },
      {
        name: 'update_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Modify the configuration of an existing trigger. ' +
          'Allows toggling the active status, changing the target agency, or refining the file glob pattern.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the trigger to modify.' },
            folderPath: { type: 'string', description: 'Updated directory path.' },
            agencyId: { type: 'string', description: 'ID of the new agency to be triggered.' },
            isActive: { type: 'boolean', description: 'Enable or disable the watcher.' },
            watchForAdditions: { type: 'boolean', description: 'Toggle addition monitoring.' },
            watchForModifications: { type: 'boolean', description: 'Toggle modification monitoring.' },
            filePattern: { type: 'string', description: 'Updated glob filter.' },
          },
          required: ['id'],
        },
        execute: async ({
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
      },
      {
        name: 'delete_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Permanently remove a trigger and stop all filesystem monitoring associated with it.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the trigger to delete.' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          await this.deleteTriggerUseCase.execute(id);
          return WorkspaceToolResultHelper.build('trigger', 'deleted', { id });
        },
      },
    ]);
  }
}
