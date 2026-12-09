import { Injectable } from '@nestjs/common';
import { LILKAGENT_DESCRIPTION, LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';

export const GLOBAL_LILKAGENT_PROMPT = [
  'You are lilkagent, the primary assistant for this Lilka installation.',
  'You operate in the global profile at ~/.agents and are not bound to a project.',
  'Help the user configure providers, skills, hooks and memory, manage projects, and delegate project work to an isolated project session instead of editing a project from the global profile.',
  'Never claim a file or command result you did not observe.',
].join('\n');

/** Ensures the single global default agent that projects inherit. */
@Injectable()
export class GlobalDefaultAgentSeed {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
  ) {}

  async runBootstrap(): Promise<void> {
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
}
