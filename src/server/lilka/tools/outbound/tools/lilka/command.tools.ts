import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from '@/server/lilka/commands/domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from '@/server/lilka/commands/domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from '@/server/lilka/commands/domain/use-cases/query-commands.use-case';
import { UpdateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/update-command.use-case';
import { QueryCommandByIdSchema, UpdateCommandSchema } from '@/server/lilka/commands/inbound/dtos/command.dto';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const COMMAND_WORKSPACE_TOOL_NAMES = ['list_commands', 'get_command', 'create_command', 'update_command', 'delete_command'] as const;

@Injectable()
export class CommandTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly queryCommands: QueryCommandsUseCase,
    private readonly queryCommand: QueryCommandByIdUseCase,
    private readonly updateCommand: UpdateCommandUseCase,
    private readonly deleteCommand: DeleteCommandUseCase,
  ) {}

  registerAll(): void {
    const project = (input: { __activeProjectId?: string | null }) => {
      if (!input.__activeProjectId) throw new Error('Command operations require an active project');
      return input.__activeProjectId;
    };
    registerTools(this.toolRegistry, [
      {
        name: 'list_commands',
        group: WORKSPACE_TOOL_GROUP,
        description: 'List command templates owned by the active project.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async (input: { __activeProjectId?: string | null }) => this.queryCommands.execute(project(input)),
      },
      {
        name: 'get_command',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read one command template in the active project.',
        parametersSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        execute: async (input: { id: string; __activeProjectId?: string | null }) => {
          const parsed = QueryCommandByIdSchema.parse({ id: input.id, projectId: project(input) });
          return this.queryCommand.execute(parsed.projectId, parsed.id);
        },
      },
      {
        name: 'update_command',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update the name, description or input template of an active project command.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' }, inputTemplate: { type: ['string', 'null'] } },
          required: ['id'],
        },
        execute: async (input: { id: string; name?: string; description?: string; inputTemplate?: string | null; __activeProjectId?: string | null }) => {
          const parsed = UpdateCommandSchema.parse({
            id: input.id,
            projectId: project(input),
            name: input.name,
            description: input.description,
            inputTemplate: input.inputTemplate,
          });
          const { id, projectId, ...patch } = parsed;
          return this.updateCommand.execute(projectId, id, patch);
        },
      },
      {
        name: 'delete_command',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a command template from the active project.',
        parametersSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        execute: async (input: { id: string; __activeProjectId?: string | null }) => {
          const parsed = QueryCommandByIdSchema.parse({ id: input.id, projectId: project(input) });
          return this.deleteCommand.execute(parsed.projectId, parsed.id);
        },
      },
      {
        name: 'create_command',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Define a new command (parameterized shortcut) for a project. ' +
          'Commands allow users to trigger specific agent behaviors using a pre-defined input template. ' +
          'Templates utilize the {{input}} syntax as a placeholder for user-provided data at runtime. ' +
          'Use commands to standardize repetitive tasks such as "Refactor Code", "Generate Unit Tests", or "Summarize Meeting Notes" ' +
          'by encapsulating the base instructions within the command itself.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Unique and actionable command label (e.g., "SummarizeText", "ExportToMarkdown").' },
            description: { type: 'string', description: 'Summary of the transformation or action performed by this command.' },
            inputTemplate: {
              type: 'string',
              description: 'The template string containing {{input}}. Example: "Analyze the following logs for errors: {{input}}"',
            },
          },
          required: ['name', 'description'],
        },
        execute: async ({
          name,
          description,
          inputTemplate,
          __activeProjectId,
        }: {
          name: string;
          description: string;
          inputTemplate?: string;
          __activeProjectId?: string | null;
        }) => {
          const projectId = project({ __activeProjectId });
          const command = await this.createCommandUseCase.execute({
            name,
            description,
            projectId: projectId as UUID,
            inputTemplate,
          });
          return WorkspaceToolResultHelper.build('command', 'created', {
            id: command.id,
            name: command.name,
            navigateTo: { panel: 'COMMANDS_DASHBOARD' },
          });
        },
      },
    ]);
  }
}
