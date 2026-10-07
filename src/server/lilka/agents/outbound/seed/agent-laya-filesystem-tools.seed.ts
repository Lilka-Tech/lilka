import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { LAYA_CHOICE_FILESYSTEM_TOOL_NAMES } from './laya-choice-filesystem-tool-names';

const LAYA_AGENT_NAME_PREFIX = 'Laya Agent';

@Injectable()
export class AgentLayaFilesystemToolsSeed implements OnModuleInit {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly queryTools: QueryToolsUseCase,
    private readonly giveToolCallPermission: GiveToolCallPermissionUseCase,
    @InjectRepository(ToolCallPermissionEntity) private readonly permissions: Repository<ToolCallPermissionEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    const agents = await this.queryAgents.execute();
    const layaAgents = agents.filter((agent) => agent.name.startsWith(LAYA_AGENT_NAME_PREFIX));
    for (const agent of layaAgents) {
      await this.ensureFilesystemTools(agent.id as UUID);
    }
  }

  private async ensureFilesystemTools(agentId: UUID): Promise<void> {
    for (const toolName of LAYA_CHOICE_FILESYSTEM_TOOL_NAMES) {
      const tools = await this.queryTools.execute({ name: toolName });
      const tool = tools[0];
      if (!tool) continue;
      const existing = await this.permissions.findOne({
        where: { agentId, kind: ToolCallPermissionKind.TOOL, toolId: tool.id as UUID },
      });
      if (existing) continue;
      await this.giveToolCallPermission.execute({
        agentId,
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id as UUID,
      } as ToolCallPermissionEntity);
    }
  }
}
