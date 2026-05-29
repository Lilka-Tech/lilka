import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateCommandUseCase } from '@/server/lilka/commands/domain/use-cases/create-command.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class CommandWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly createCommandUseCase: CreateCommandUseCase,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register(
      'create_command',
      async ({ name, description, agentId, inputTemplate }: { name: string; description: string; agentId: string; inputTemplate?: string }) => {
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
    );
  }
}
