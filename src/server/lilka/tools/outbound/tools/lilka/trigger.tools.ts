import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import * as cron from 'node-cron';
import { z } from 'zod';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { CreateTriggerSchema, MutationDeleteTriggerInput, toTriggerResponse, UpdateTriggerSchema } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const TRIGGER_WORKSPACE_TOOL_NAMES = ['list_triggers', 'create_trigger', 'update_trigger', 'delete_trigger', 'cancel_trigger'] as const;
const TriggerToolType = z.enum(['file-watch', 'cron', 'idle', 'agency-task-complete', 'recording-complete', 'agent-response-complete']);

/** Strip server-owned project identity from every branch of the native input schema. */
function publicSchema(schema: z.ZodType): Record<string, unknown> {
  const value = z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as Record<string, any>;
  const strip = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (node.properties) delete node.properties.projectId;
    if (Array.isArray(node.required)) node.required = node.required.filter((key: string) => key !== 'projectId');
    if (node.properties?.type?.enum)
      node.properties.type.enum = node.properties.type.enum.filter((item: string) => TriggerToolType.options.includes(item as any));
    for (const item of Object.values(node))
      if (Array.isArray(item)) item.forEach(strip);
      else strip(item);
  };
  strip(value);
  value.type = 'object';
  return value;
}
function scoped(input: Record<string, unknown>) {
  const projectId = z.uuid().parse(input.__activeProjectId);
  return { ...input, projectId };
}
function checkTypeAndCron(input: { type?: string; cronExpression?: string | null }) {
  if (input.type !== undefined) TriggerToolType.parse(input.type);
  if (input.cronExpression != null && !cron.validate(input.cronExpression)) throw new Error(`Invalid cron expression: "${input.cronExpression}"`);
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
          'List active project triggers and all configuration fields, including file-watch, cron, idle, agency-task-complete, recording-complete and agent-response-complete. Project identity comes from the runtime.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async (input: Record<string, unknown>) =>
          (await this.queryTriggersUseCase.execute(scoped(input).projectId)).map((trigger) => ({
            ...this.workspaceMappers.mapTriggerSummary(trigger),
            ...toTriggerResponse(trigger),
          })),
      },
      {
        name: 'create_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create an active project trigger using the native type-specific contract: file-watch requires folderPath and agencyId; cron requires cronExpression and an agent/agency target; idle requires idleDuration and agencyId; agency-task-complete requires sourceAgencyId and agencyId; recording-complete and agent-response-complete require an agent or agency target. Duration uses 30m/2h/1d; filePattern is a regular expression. Cron supports timezone, runOnce, conversationId and resumePrompt. Defaults to file-watch. Persisting a trigger does not prove execution.',
        parametersSchema: publicSchema(CreateTriggerSchema),
        execute: async (input: Record<string, unknown>) => {
          const data = CreateTriggerSchema.parse({ ...scoped(input), type: input.type ?? 'file-watch' });
          checkTypeAndCron(data);
          if (
            ['cron', 'recording-complete', 'agent-response-complete'].includes(data.type) &&
            !('agentId' in data && data.agentId) &&
            !('agencyId' in data && data.agencyId)
          )
            throw new Error('Choose an agentId or agencyId target');
          const trigger = await this.createTriggerUseCase.execute(data);
          return WorkspaceToolResultHelper.build('trigger', 'created', { id: trigger.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } });
        },
      },
      {
        name: 'update_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update an active project trigger using native validation and scope guards. Supports all six UI types and their fields: watch flags/regex, cron/timezone/conversation/resume/runOnce, idleDuration and sourceAgencyId. Nullable fields can be cleared. Inspect the current configuration before changing type.',
        parametersSchema: publicSchema(UpdateTriggerSchema),
        execute: async (input: Record<string, unknown>) => {
          const data = UpdateTriggerSchema.parse(scoped(input));
          checkTypeAndCron(data);
          const trigger = await this.updateTriggerUseCase.execute(data);
          if (!trigger) throw new Error('Trigger not found in the active project');
          return WorkspaceToolResultHelper.build('trigger', 'updated', { id: trigger.id, navigateTo: { panel: 'TRIGGERS_DASHBOARD' } });
        },
      },
      {
        name: 'delete_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a trigger in the active project and stop its monitoring or scheduled execution.',
        parametersSchema: publicSchema(MutationDeleteTriggerInput),
        execute: async (input: Record<string, unknown>) => {
          const { projectId, id } = MutationDeleteTriggerInput.parse(scoped(input));
          await this.deleteTriggerUseCase.execute(projectId, id);
          return WorkspaceToolResultHelper.build('trigger', 'deleted', { id });
        },
      },
      {
        name: 'cancel_trigger',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Deactivate an active project trigger without deleting its record.',
        parametersSchema: publicSchema(MutationDeleteTriggerInput),
        execute: async (input: Record<string, unknown>) => {
          const { projectId, id } = MutationDeleteTriggerInput.parse(scoped(input));
          await this.changeTriggerStatusUseCase.execute(projectId, id, false);
          return WorkspaceToolResultHelper.build('trigger', 'cancelled', { id });
        },
      },
    ]);
  }
}
