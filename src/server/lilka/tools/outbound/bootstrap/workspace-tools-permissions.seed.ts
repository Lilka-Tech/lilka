import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/domain/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '../../domain/types/tool.types';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';

const DEFAULT_AGENT_NAMES = new Set(['Assistente Geral', 'Orch', 'Turbo', 'Memory Manager', 'Improvement Manager', 'Lilka', 'General Assistant']);
const PERMISSION_TOOL_GROUPS = new Set([
  WORKSPACE_TOOL_GROUP,
  SKILL_TOOL_GROUP,
  'ai',
  'code',
  'browser_cli',
  'filesystem',
  'git',
  'connectors',
  'office',
  'code_mode',
]);

@Injectable()
export class WorkspaceToolsPermissionsSeed {
  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    @InjectRepository(ToolCallPermissionEntity)
    private readonly toolCallPermissionRepo: Repository<ToolCallPermissionEntity>,
    private readonly giveToolCallPermissionUseCase: GiveToolCallPermissionUseCase,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly toolRegistry: ToolRegistryContract,
  ) {}

  async seedPermissions(): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute();
    const defaultAgents = agents.filter((agent: AgentEntity) => DEFAULT_AGENT_NAMES.has(agent.name));
    if (defaultAgents.length === 0) return;

    const toolNames = this.toolRegistry
      .values()
      .filter((tool) => PERMISSION_TOOL_GROUPS.has(tool.group))
      .map((tool) => tool.name);

    for (const defaultAgent of defaultAgents) {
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
}
