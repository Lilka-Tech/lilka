import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { VIDEO_EDITOR_AGENT_NAME } from '@/server/lilka/agents/outbound/seed/video-editor-agent.seed';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { isToolPermissionSelectable } from '../../domain/services/capability-permission-policy.helpers';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';

const VIDEO_EDITOR_TOOL_GROUPS = new Set(['video', 'ai', 'filesystem', 'system']);

@Injectable()
export class VideoEditorToolsPermissionsSeed {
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
    const videoEditor = agents.find((agent) => agent.name === VIDEO_EDITOR_AGENT_NAME);
    if (!videoEditor) return;

    const toolNames = this.toolRegistry
      .values()
      .filter((tool) => VIDEO_EDITOR_TOOL_GROUPS.has(tool.group) && isToolPermissionSelectable(true, tool))
      .map((tool) => tool.name);

    for (const toolName of toolNames) {
      const tools = await this.queryToolsUseCase.execute({ name: toolName });
      const toolEntity = tools[0];
      if (!toolEntity) continue;

      const existing = await this.toolCallPermissionRepo.findOne({
        where: {
          agentId: videoEditor.id,
          kind: ToolCallPermissionKind.TOOL,
          toolId: toolEntity.id as UUID,
        },
      });
      if (existing) continue;

      await this.giveToolCallPermissionUseCase.execute({
        agentId: videoEditor.id,
        kind: ToolCallPermissionKind.TOOL,
        toolId: toolEntity.id as UUID,
      } as ToolCallPermissionEntity);
    }
  }
}
