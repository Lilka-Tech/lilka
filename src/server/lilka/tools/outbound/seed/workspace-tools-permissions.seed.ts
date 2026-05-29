import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/domain/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WorkspaceToolSchemas } from '../../outbound/registry/tools/lilka-workspace-tools/workspace.config';

const DEFAULT_AGENT_NAME = 'General Assistant';

@Injectable()
export class WorkspaceToolsPermissionsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo: Repository<ToolCallPermissionEntity>,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    private readonly queryToolsUseCase: QueryToolsUseCase,
  ) {}

  async onApplicationBootstrap() {
    await this.seedPermissions();
  }

  private async seedPermissions() {
    const agents = await this.queryAgentsUseCase.execute();

    const defaultAgent = agents.find((a: AgentEntity) => a.name === DEFAULT_AGENT_NAME);
    if (!defaultAgent) return;

    const toolNames = Object.keys(WorkspaceToolSchemas);

    for (const toolName of toolNames) {
      const tools = await this.queryToolsUseCase.execute({ name: toolName });
      const toolEntity = tools[0];
      if (!toolEntity) continue;

      const existing = await this.toolCallPermissionRepo.findOne({
        where: {
          agentId: defaultAgent.id,
          kind: ToolCallPermissionKind.TOOL,
          toolId: toolEntity.id as UUID,
        },
      });
      if (existing) continue;

      await this.giveToolCallPermissionUseCase.execute({
        agentId: defaultAgent.id,
        kind: ToolCallPermissionKind.TOOL,
        toolId: toolEntity.id as UUID,
      } as ToolCallPermissionEntity);
    }
  }
}
