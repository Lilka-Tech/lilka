import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { LILKAGENT_DESCRIPTION, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { AgentEntity } from '../../domain/entities/agent.entity';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';

export const GLOBAL_LILKAGENT_PROMPT = [
  'You are lilkagent, the primary assistant for this Lilka installation.',
  'You operate in the global profile at ~/.agents and are not bound to a project.',
  'Help the user configure providers, skills, hooks and memory, manage projects, and delegate project work to an isolated project session instead of editing a project from the global profile.',
  'Never claim a file or command result you did not observe.',
].join('\n');

export const RETIRED_SEEDED_SYSTEM_AGENT_NAMES = [
  'Context Compressor',
  'Conversation Titler',
  'Chronicle Curator',
  'Operational Memory Curator',
  'Improvement Manager',
] as const;

/** Ensures the single global default agent (`lilkagent`) and removes retired default system seed agents. */
@Injectable()
export class GlobalDefaultAgentSeed {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.cleanupRetiredSeededAgents();
    const agents = await this.queryAgents.execute();
    if (agents.some((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !agent.scopeProjectId)) return;
    await this.createAgent.execute({
      name: LILKAGENT_NAME,
      description: LILKAGENT_DESCRIPTION,
      systemPrompt: GLOBAL_LILKAGENT_PROMPT,
      temperature: 0.7,
      scopeType: AgentScopeType.GLOBAL,
      scopeProjectId: null,
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
      toolExecutionMode: ToolExecutionMode.SYNC,
      injectProjectMemory: true,
      injectUserMemory: true,
      injectKnowledgeContext: true,
      injectSkillMarkdown: false,
    });
  }

  private async cleanupRetiredSeededAgents(): Promise<void> {
    const dataSource = this.dataSource;
    if (!dataSource?.isInitialized) return;
    const retired = await dataSource.getRepository(AgentEntity).find({
      where: {
        type: AgentType.SYSTEM,
        name: In([...RETIRED_SEEDED_SYSTEM_AGENT_NAMES]),
      },
      select: { id: true },
    });
    if (retired.length === 0) return;

    const ids = retired.map((agent) => agent.id);
    const placeholders = ids.map(() => '?').join(', ');
    await serializeDataSourceWrite(dataSource, () =>
      dataSource.transaction(async (manager) => {
        await manager.query(`UPDATE step_entity SET agentId = NULL WHERE agentId IN (${placeholders})`, ids);
        await manager.query(`DELETE FROM tool_call_permission WHERE agentId IN (${placeholders}) OR advisorAgentId IN (${placeholders})`, [...ids, ...ids]);
        await manager.query(`DELETE FROM agent_knowledge_lab_binding_entity WHERE agentId IN (${placeholders})`, ids);
        await manager.query(`DELETE FROM hook_definition_entity WHERE ownerType = 'agent' AND ownerId IN (${placeholders})`, ids);
        await manager.getRepository(AgentEntity).delete({ id: In(ids) });
      }),
    );
  }
}
