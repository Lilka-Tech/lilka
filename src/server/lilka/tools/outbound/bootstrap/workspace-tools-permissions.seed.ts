import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { isToolPermissionSelectable } from '../../domain/services/capability-permission-policy.helpers';
import { HARNESS_CONTROL_TOOL_GROUP, SKILL_TOOL_GROUP, WORKSPACE_TOOL_GROUP } from '../../domain/types/tool.types';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WEB_RESEARCH_AUTO_GRANT_TOOL_NAMES } from '../tools/system/general/web-research.constants';

const TITLER_TOOLS = new Set(['read_conversation_messages', 'update_conversation_title']);
const OPERATIONAL_CURATOR = 'Operational Memory Curator';
const MEMORY_CURATORS = new Set([OPERATIONAL_CURATOR, 'Chronicle Curator']);
const DEFAULT_AGENT_NAMES = new Set([
  'lilkagent',
  'Assistente Geral',
  'Orch',
  'Turbo',
  'Improvement Manager',
  'Lilka',
  'General Assistant',
  ...MEMORY_CURATORS,
]);
const MEMORY_WRITE_TOOLS = new Set([
  'publish_memory_candidates',
  'write_operational_memory',
  'publish_chronicle',
  'publish_reassessment_decision',
  'read_reassessment_record',
  'read_curation_sources',
  'read_previous_chronicle',
]);
const CURATOR_COMMON_TOOLS = new Set([
  'publish_memory_candidates',
  'read_trigger_source',
  'read_curation_sources',
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'send_notification',
  'publish_reassessment_decision',
  'read_reassessment_record',
  'file_read',
  'file_read_range',
  'file_stat',
  'transcribe_audio',
  'transcribe_video',
]);
const PERMISSION_TOOL_GROUPS = new Set([
  WORKSPACE_TOOL_GROUP,
  HARNESS_CONTROL_TOOL_GROUP,
  SKILL_TOOL_GROUP,
  'ai',
  'code',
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
    const defaultAgents = agents.filter((agent: AgentEntity) =>
      agent.id === CONVERSATION_TITLER_AGENT_ID ? agent.type === AgentType.SYSTEM : DEFAULT_AGENT_NAMES.has(agent.name),
    );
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

    for (const defaultAgent of defaultAgents) {
      const selectedToolNames =
        defaultAgent.id === CONVERSATION_TITLER_AGENT_ID
          ? toolNames.filter((name) => TITLER_TOOLS.has(name))
          : MEMORY_CURATORS.has(defaultAgent.name)
            ? toolNames.filter(
                (name) =>
                  (defaultAgent.name === 'Chronicle Curator'
                    ? ['read_trigger_source', 'read_curation_sources', 'read_previous_chronicle', 'publish_chronicle'].includes(name)
                    : CURATOR_COMMON_TOOLS.has(name)) ||
                  (defaultAgent.name === OPERATIONAL_CURATOR &&
                    ['list_operational_memory_tools', 'read_operational_memory', 'write_operational_memory'].includes(name)),
              )
            : toolNames.filter((name) => !MEMORY_WRITE_TOOLS.has(name) && name !== 'read_trigger_source');

      if (MEMORY_CURATORS.has(defaultAgent.name)) {
        const desired = new Set(selectedToolNames);
        for (const permission of defaultAgent.toolCallPermissions ?? []) {
          if (permission.kind !== ToolCallPermissionKind.TOOL || !permission.tool || desired.has(permission.tool.name)) continue;
          await this.toolCallPermissionRepo.delete({ id: permission.id });
        }
      }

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
