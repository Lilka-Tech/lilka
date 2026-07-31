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
            projectId: { type: 'string', description: 'The project UUID that owns this command.' },
            inputTemplate: {
              type: 'string',
              description: 'The template string containing {{input}}. Example: "Analyze the following logs for errors: {{input}}"',
            },
          },
          required: ['name', 'description', 'projectId'],
        },
        execute: async ({ name, description, projectId, inputTemplate }: { name: string; description: string; projectId: string; inputTemplate?: string }) => {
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
