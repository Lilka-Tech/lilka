import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import * as cron from 'node-cron';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const TRIGGER_WORKSPACE_TOOL_NAMES = ['list_triggers', 'create_trigger', 'update_trigger', 'delete_trigger', 'cancel_trigger'] as const;

type TriggerToolType = 'file-watch' | 'cron';

function parseTriggerType(type?: string): TriggerToolType {
  if (type === 'cron') return 'cron';
  return 'file-watch';
}

function assertValidCronExpression(expression: string): void {
  if (!cron.validate(expression)) {
    throw new Error(`Invalid cron expression: "${expression}"`);
  }
}

function assertCronTarget(agentId?: string, agencyId?: string): void {
  if (!agentId && !agencyId) {
    throw new Error('Cron triggers require agentId or agencyId');
  }
}

@Injectable()
export class TriggerTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly updateTriggerUseCase: UpdateTriggerUseCase,
    private readonly deleteTriggerUseCase: DeleteTriggerUseCase,
    private readonly changeTriggerStatusUseCase: ChangeTriggerStatusUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_triggers',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve all triggers (file-watch and cron). ' +
          'File-watch triggers monitor folders for file events and launch an agency. ' +
          'Cron triggers run on a schedule and invoke a configured agent or agency.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async ({ projectId }: { projectId: string }) => {
          const triggers = await this.queryTriggersUseCase.execute(projectId);
          return triggers.map((trigger) => this.workspaceMappers.mapTriggerSummary(trigger));
        },
      },
      {
        name: 'create_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a trigger. Use type "file-watch" (default) to monitor a directory for file events, ' +
          'or type "cron" to schedule recurring invocations of an agent or agency. ' +
          'For file-watch: provide folderPath and agencyId. ' +
          'For cron: provide cronExpression and agentId or agencyId.',
        parametersSchema: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['file-watch', 'cron'], description: 'Trigger type. Defaults to file-watch.' },
            name: { type: 'string', description: 'Optional display name.' },
            isActive: { type: 'boolean', description: 'Initial active state. Defaults to true.' },
            folderPath: { type: 'string', description: 'Directory to monitor (file-watch only).' },
            agencyId: { type: 'string', description: 'Agency to invoke (required for file-watch; optional for cron).' },
            agentId: { type: 'string', description: 'Agent to invoke (cron only; provide agentId or agencyId).' },
            watchForAdditions: { type: 'boolean', description: 'Trigger on new files (file-watch). Defaults to true.' },
            watchForModifications: { type: 'boolean', description: 'Trigger on file updates (file-watch). Defaults to false.' },
            filePattern: { type: 'string', description: 'Glob filter for file-watch (e.g., "*.md").' },
            cronExpression: { type: 'string', description: 'Cron schedule (cron only, e.g., "0 9 * * *").' },
            timezone: { type: 'string', description: 'IANA timezone for cron (e.g., "America/New_York").' },
          },
        },
        execute: async ({
          type,
          name,
          folderPath,
          agencyId,
          agentId,
          isActive,
          watchForAdditions,
          watchForModifications,
          filePattern,
          cronExpression,
          timezone,
          projectId,
        }: {
          type?: TriggerToolType;
          name?: string;
          folderPath?: string;
          agencyId?: string;
          agentId?: string;
          isActive?: boolean;
          watchForAdditions?: boolean;
          watchForModifications?: boolean;
          filePattern?: string;
          cronExpression?: string;
          timezone?: string;
          projectId: string;
        }) => {
          const triggerType = parseTriggerType(type);

          if (triggerType === 'cron') {
            if (!cronExpression) {
              throw new Error('cronExpression is required for cron triggers');
            }
            assertValidCronExpression(cronExpression);
            assertCronTarget(agentId, agencyId);

            const trigger = await this.createTriggerUseCase.execute({
              projectId,
              type: TriggerType.CRON,
              name,
              cronExpression,
              timezone,
              agencyId,
              agentId,
              isActive: isActive ?? true,
            });
            return WorkspaceToolResultHelper.build('trigger', 'created', {
              id: trigger.id,
              navigateTo: { panel: 'TRIGGERS_DASHBOARD' },
            });
          }

          if (!folderPath || !agencyId) {
            throw new Error('folderPath and agencyId are required for file-watch triggers');
          }

          const trigger = await this.createTriggerUseCase.execute({
            projectId,
            type: TriggerType.FILE_WATCH,
            name,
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
          'Modify an existing trigger. Supports file-watch fields (folderPath, agencyId, filePattern, watch flags) ' +
          'and cron fields (cronExpression, timezone, agentId, agencyId, type, name).',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the trigger to modify.' },
            type: { type: 'string', enum: ['file-watch', 'cron'], description: 'Updated trigger type.' },
            name: { type: 'string', description: 'Updated display name.' },
            folderPath: { type: 'string', description: 'Updated directory path (file-watch).' },
            agencyId: { type: 'string', description: 'Updated agency to invoke.' },
            agentId: { type: 'string', description: 'Updated agent to invoke (cron).' },
            isActive: { type: 'boolean', description: 'Enable or disable the trigger.' },
            watchForAdditions: { type: 'boolean', description: 'Toggle addition monitoring (file-watch).' },
            watchForModifications: { type: 'boolean', description: 'Toggle modification monitoring (file-watch).' },
            filePattern: { type: 'string', description: 'Updated glob filter (file-watch).' },
            cronExpression: { type: 'string', description: 'Updated cron schedule.' },
            timezone: { type: 'string', description: 'Updated IANA timezone for cron.' },
          },
          required: ['id'],
        },
        execute: async ({
          id,
          type,
          name,
          folderPath,
          agencyId,
          agentId,
          isActive,
          watchForAdditions,
          watchForModifications,
          filePattern,
          cronExpression,
          timezone,
          projectId,
        }: {
          id: string;
          type?: TriggerToolType;
          name?: string;
          folderPath?: string;
          agencyId?: string;
          agentId?: string;
          isActive?: boolean;
          watchForAdditions?: boolean;
          watchForModifications?: boolean;
          filePattern?: string;
          cronExpression?: string;
          timezone?: string;
          projectId: string;
        }) => {
          if (cronExpression !== undefined) {
            assertValidCronExpression(cronExpression);
          }

          const trigger = await this.updateTriggerUseCase.execute({
            projectId,
            id,
            type: type ? (type === 'cron' ? TriggerType.CRON : TriggerType.FILE_WATCH) : undefined,
            name,
            folderPath,
            agencyId,
            agentId,
            isActive,
            watchForAdditions,
            watchForModifications,
            filePattern,
            cronExpression,
            timezone,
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
        description: 'Permanently remove a trigger and stop all monitoring or scheduled execution associated with it.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the trigger to delete.' } },
          required: ['id'],
        },
        execute: async ({ id, projectId }: { id: string; projectId: string }) => {
          await this.deleteTriggerUseCase.execute(projectId, id);
          return WorkspaceToolResultHelper.build('trigger', 'deleted', { id });
        },
      },
      {
        name: 'cancel_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Cancel a scheduled or active trigger without deleting its record. ' +
          'Deactivates the trigger so it will not fire again. Use delete_trigger to remove it permanently.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the trigger to cancel.' } },
          required: ['id'],
        },
        execute: async ({ id, projectId }: { id: string; projectId: string }) => {
          await this.changeTriggerStatusUseCase.execute(projectId, id, false);
          return WorkspaceToolResultHelper.build('trigger', 'cancelled', { id });
        },
      },
    ]);
  }
}
