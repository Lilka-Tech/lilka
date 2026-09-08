import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { resolveUniqueConfiguredModelId } from './memory-manager-agent.seed';
import { VIDEO_EDITOR_BASE_SYSTEM_PROMPT, VIDEO_EDITOR_PROMPT_VERSION } from './video-editor-agent.prompt';

export const VIDEO_EDITOR_AGENT_NAME = 'Video Editor';
export const VIDEO_EDITOR_AGENT_DESCRIPTION =
  'Unified editorial agent for automated video production: understands raw material, decides cuts/visuals/audio in structured artifacts, compiles VideoIR, and reviews rendered output.';

@Injectable()
export class VideoEditorAgentSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(VideoEditorAgentSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((agent) => agent.name === VIDEO_EDITOR_AGENT_NAME);
    const bootstrapModelId = resolveUniqueConfiguredModelId(agents);

    if (existing) {
      const patch = {
        ...(existing.description !== VIDEO_EDITOR_AGENT_DESCRIPTION ? { description: VIDEO_EDITOR_AGENT_DESCRIPTION } : {}),
        ...(shouldMigrateVideoEditorPrompt(existing.systemPrompt) ? { systemPrompt: VIDEO_EDITOR_BASE_SYSTEM_PROMPT } : {}),
        ...(!existing.model && bootstrapModelId ? { modelId: bootstrapModelId } : {}),
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        toolExecutionMode: ToolExecutionMode.SYNC,
      };

      if (Object.keys(patch).length > 0) {
        await this.updateAgentUseCase.execute(existing.id, patch, { nativeIdentityMigration: true });
        this.logger.info('Video Editor agent migrated');
      }
      return;
    }

    this.logger.info('Creating Video Editor agent');
    await this.createAgentUseCase.execute(
      {
        name: VIDEO_EDITOR_AGENT_NAME,
        description: VIDEO_EDITOR_AGENT_DESCRIPTION,
        systemPrompt: VIDEO_EDITOR_BASE_SYSTEM_PROMPT,
        temperature: 0.4,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        toolExecutionMode: ToolExecutionMode.SYNC,
        ...(bootstrapModelId ? { modelId: bootstrapModelId } : {}),
      },
      { nativeIdentityMigration: true },
    );
    this.logger.info('Video Editor agent created');
  }
}

export function shouldMigrateVideoEditorPrompt(systemPrompt?: string | null): boolean {
  const prompt = systemPrompt?.trim() ?? '';
  return !prompt.includes(VIDEO_EDITOR_PROMPT_VERSION);
}
