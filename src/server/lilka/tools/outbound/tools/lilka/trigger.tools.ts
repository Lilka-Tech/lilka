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
          'List all filesystem triggers. Triggers monitor folders and automatically start the execution of an agency when files are added or modified.',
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
          'Create a filesystem trigger. Monitors a folder and automatically runs an agency when files are added or modified. ' +
          'Use list_agencies to obtain the agencyId.',
        parametersSchema: {
          type: 'object',
          properties: {
            folderPath: { type: 'string', description: 'Path of the folder to monitor (e.g. "~/Downloads", "./input")' },
            agencyId: { type: 'string', description: 'ID of the agency to execute when a file is detected' },
            isActive: { type: 'boolean', description: 'Whether the trigger is active (default: true)' },
            watchForAdditions: { type: 'boolean', description: 'Monitor file additions (default: true)' },
            watchForModifications: { type: 'boolean', description: 'Monitor file modifications (default: false)' },
            filePattern: { type: 'string', description: 'Glob pattern to filter files (e.g. "*.pdf", "*.{jpg,png}"). Optional.' },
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
        description: 'Update an existing trigger. Use list_triggers to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the trigger to update' },
            folderPath: { type: 'string', description: 'New folder path' },
            agencyId: { type: 'string', description: 'ID of the new agency' },
            isActive: { type: 'boolean', description: 'Enable or disable' },
            watchForAdditions: { type: 'boolean', description: 'Monitor additions' },
            watchForModifications: { type: 'boolean', description: 'Monitor modifications' },
            filePattern: { type: 'string', description: 'New glob pattern' },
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
        description: 'Delete a trigger. Folder monitoring will be stopped.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the trigger to delete' } },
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
