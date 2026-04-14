import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { CommandService } from '@/server/lilka/commands/domain/services/command.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class CommandWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly commandService: CommandService,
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
        const command = await this.commandService.createCommand({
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
