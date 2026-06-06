import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, ORCH_SYSTEM_PROMPT } from './agent-system.prompts';

@Injectable()
export class AgentSeed implements OnApplicationBootstrap {
  private readonly defaultAgentName = 'Assistente Geral';
  private readonly legacyDefaultAgentNames = ['Lilka', 'General Assistant'];
  private readonly orchAgentName = 'Orch';
  private readonly legacyOrchAgentNames = ['Turbo'];

  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    await this.seedDefaultAgent();
    await this.seedOrchAgent();
  }

  private async seedDefaultAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((agent) => agent.name === this.defaultAgentName) ?? agents.find((agent) => this.legacyDefaultAgentNames.includes(agent.name));

    if (existing) {
      // Only migrate name and structural fields — don't overwrite user's systemPrompt
      await this.updateAgentUseCase.execute(existing.id, {
        name: this.defaultAgentName,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: this.defaultAgentName,
      description: 'General-purpose assistant agent. Answers questions, helps with tasks, and runs commands.',
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      temperature: 0.7,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
  }

  private async seedOrchAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === this.orchAgentName) ?? agents.find((a) => this.legacyOrchAgentNames.includes(a.name));

    if (existing) {
      await this.updateAgentUseCase.execute(existing.id, {
        name: this.orchAgentName,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: this.orchAgentName,
      description: 'Orchestration agent that decomposes complex requests into subtasks and delegates to specialized subagents.',
      systemPrompt: ORCH_SYSTEM_PROMPT,
      temperature: 0.4,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
  }
}
