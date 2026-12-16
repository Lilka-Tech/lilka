import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { isToolPermissionSelectable } from '../../domain/services/capability-permission-policy.helpers';
import { HARNESS_CONTROL_TOOL_GROUP, SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '../../domain/types/tool.types';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '../tools/system/general/web-research.constants';

const MEMORY_WRITE_TOOLS = new Set([
  'publish_memory_candidates',
  'write_operational_memory',
  'publish_chronicle',
  'publish_reassessment_decision',
  'read_reassessment_record',
  'read_curation_sources',
  'read_previous_chronicle',
]);

const PERMISSION_TOOL_GROUPS = new Set([
  WORKSPACE_TOOL_GROUP,
  HARNESS_CONTROL_TOOL_GROUP,
  SKILL_TOOL_GROUP,
  'ai',
  'code',
  'filesystem',
  'shell',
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
    const defaultAgents = agents.filter((agent: AgentEntity) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase());
    if (defaultAgents.length === 0) return;

    const toolNames = [
      ...new Set([
        ...this.toolRegistry
          .values()
          .filter((tool) => PERMISSION_TOOL_GROUPS.has(tool.group) && isToolPermissionSelectable(true, tool))
          .map((tool) => tool.name),
        ...WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES,
      ]),
    ];

    const allSelectableToolNames = [
      ...new Set([
        ...this.toolRegistry
          .values()
          .filter((tool) => isToolPermissionSelectable(true, tool))
          .map((tool) => tool.name),
        ...WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES,
      ]),
    ];

    for (const defaultAgent of defaultAgents) {
      const isGlobalLilkagent = !defaultAgent.scopeProjectId;
      const basePool = isGlobalLilkagent ? allSelectableToolNames : toolNames;
      const selectedToolNames = basePool.filter((name) => !MEMORY_WRITE_TOOLS.has(name) && name !== 'read_trigger_source');

      for (const toolName of selectedToolNames) {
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
