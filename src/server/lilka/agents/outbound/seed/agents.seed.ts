import { Injectable } from '@nestjs/common';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, ORCH_SYSTEM_PROMPT } from './agent-system.prompts';

export const DEFAULT_AGENT_DESCRIPTION =
  'Primary project assistant: executes work with tools, manages the Lilka workspace when needed, and learns from feedback. Hooks handle memory extraction, titles, compression, and post-session improvement review.';
export const ORCH_AGENT_DESCRIPTION =
  'Delegation orchestrator that decomposes complex requests, spawns focused subagents, compares their outputs, iterates on gaps, and returns a consolidated result.';

@Injectable()
export class AgentSeed {
  private readonly defaultAgentName = 'Assistente Geral';
  private readonly orchAgentName = 'Orch';

  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async runPostListenBootstrap() {
    await this.seedDefaultAgent();
    await this.seedOrchAgent();
  }

  private async seedDefaultAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((agent) => agent.name === this.defaultAgentName);

    if (existing) {
      await this.updateAgentUseCase.execute(
        existing.id,
        {
          name: this.defaultAgentName,
          description: this.defaultAgentDescription,
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
          toolExecutionMode: ToolExecutionMode.SYNC,
        },
        { nativeIdentityMigration: true },
      );
      return;
    }

    await this.createAgentUseCase.execute(
      {
        name: this.defaultAgentName,
        description: this.defaultAgentDescription,
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        temperature: 0.7,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.SYNC,
      },
      { nativeIdentityMigration: true },
    );
  }

  private async seedOrchAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === this.orchAgentName);

    if (existing) {
      await this.updateAgentUseCase.execute(
        existing.id,
        {
          name: this.orchAgentName,
          description: this.orchAgentDescription,
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
          toolExecutionMode: ToolExecutionMode.ASYNC,
        },
        { nativeIdentityMigration: true },
      );
      return;
    }

    await this.createAgentUseCase.execute(
      {
        name: this.orchAgentName,
        description: this.orchAgentDescription,
        systemPrompt: ORCH_SYSTEM_PROMPT,
        temperature: 0.4,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.ASYNC,
      },
      { nativeIdentityMigration: true },
    );
  }

  private get defaultAgentDescription(): string {
    return DEFAULT_AGENT_DESCRIPTION;
  }

  private get orchAgentDescription(): string {
    return ORCH_AGENT_DESCRIPTION;
  }
}
