import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const COMMAND_WORKSPACE_TOOL_NAMES = ['create_command'] as const;

@Injectable()
export class CommandTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly createCommandUseCase: CreateCommandUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'create_command',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a command (shortcut) for an agent. Commands allow running an agent with a preconfigured input template. ' +
          'The template may contain {{input}} as a placeholder for user input. ' +
          'Example: a template "Summarize the following text: {{input}}" lets the user paste any text and the agent will summarize it.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Command name (e.g. "Summarize Text", "Generate Ideas")' },
            description: { type: 'string', description: 'Description of what the command does' },
            agentId: { type: 'string', description: 'ID of the agent that will execute the command' },
            inputTemplate: {
              type: 'string',
              description: 'Input template with {{input}} as placeholder. Example: "Translate to English: {{input}}"',
            },
          },
          required: ['name', 'description', 'agentId'],
        },
        execute: async ({ name, description, agentId, inputTemplate }: { name: string; description: string; agentId: string; inputTemplate?: string }) => {
          const command = await this.createCommandUseCase.execute({
            name,
            description,
            agentId: agentId as UUID,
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
