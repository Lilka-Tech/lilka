import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class CommandWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly createCommandUseCase: CreateCommandUseCase,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register(
      'create_command',
      async ({
        name,
        description,
        agentId,
        inputTemplate,
      }: {
        name: string;
        description: string;
        agentId: string;
        inputTemplate?: string;
      }) => {
        const command = await this.createCommandUseCase.execute({
          name,
          description,
          agentId,
          inputTemplate,
        });
        return this.resultHelper.build('command', 'created', {
          id: command.id,
          name: command.name,
          navigateTo: { panel: 'COMMANDS_DASHBOARD' },
        });
      },
    );
  }
}
