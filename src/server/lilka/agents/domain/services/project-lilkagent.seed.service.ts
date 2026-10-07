import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import {
  LILKAGENT_DESCRIPTION,
  LILKAGENT_LEGACY_AGENT_NAMES,
  LILKAGENT_NAME,
} from '@/server/shared/constants/lilkagent.constants';
import type { UUID } from '@/server/shared/types/uuid';
import { CreateAgentUseCase } from '../use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../use-cases/query-agents.use-case';
import { DEFAULT_SYSTEM_PROMPT } from '../../outbound/seed/agent-system.prompts';

@Injectable()
export class ProjectLilkagentSeedService {
  constructor(
    @InjectPinoLogger(ProjectLilkagentSeedService.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
  ) {}

  async ensureForProject(projectId: UUID | string): Promise<void> {
    const agents = await this.queryAgentsUseCase.execute(projectId as UUID);
    const existing =
      agents.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ??
      agents.find((agent) => LILKAGENT_LEGACY_AGENT_NAMES.some((legacy) => legacy.toLowerCase() === agent.name.toLowerCase()));
    if (existing) return;

    this.logger.info(`Creating ${LILKAGENT_NAME} for project ${projectId}`);
    await this.createAgentUseCase.execute(
      {
        name: LILKAGENT_NAME,
        description: LILKAGENT_DESCRIPTION,
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        temperature: 0.7,
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: projectId as UUID,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        toolExecutionMode: ToolExecutionMode.SYNC,
      },
      { nativeIdentityMigration: true },
    );
  }
}
