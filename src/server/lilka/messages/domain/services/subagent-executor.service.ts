import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { streamText } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AppStreamToolCall } from '@/server/lilka/messages/domain/types/stream-events';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { MessageMapperContract } from '../contracts/message-mapper.contract';
import { ModelProviderContract } from '../contracts/model-provider.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import type { SubagentStreamEvent } from '../types/stream-events';
import { SUBAGENT_TOOL_NAMES } from '../types/subagent-tools.const';
import { ToolSetBuilderService } from './tool-set-builder.service';
import { PinoLogger } from 'nestjs-pino';

export interface ExecuteSubagentParams {
  parentAgent: AgentEntity;
  model: ModelEntity;
  prompt: string;
  systemPrompt?: string;
  depth: number;
}

export interface ExecuteTeamParams {
  parentAgent: AgentEntity;
  model: ModelEntity;
  objective: string;
  suggestedTasks: string[];
  leaderSystemPrompt?: string;
  depth: number;
}

interface SubagentToolCallArgs {
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
}

@Injectable()
export class SubagentExecutorService {
  static readonly MAX_DEPTH = 3;
  /** @deprecated Use SUBAGENT_TOOL_NAMES from constants/subagent-tools.const instead. */
  static readonly SUBAGENT_TOOL_NAMES: readonly string[] = SUBAGENT_TOOL_NAMES;

  constructor(
    private readonly logger: PinoLogger,
    private readonly modelProvider: ModelProviderContract,
    private readonly toolSetBuilder: ToolSetBuilderService,
    @Inject(MessageMapperContract) private readonly messageMapper: MessageMapperContract,
    private readonly userSettingsService: UserSettingsContract,
  ) {
    this.logger.setContext(SubagentExecutorService.name);}

  async *executeSubagentStream(
    params: ExecuteSubagentParams,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, prompt, depth } = params;
    const subagentId = randomUUID();
    const role = params.systemPrompt || 'Helpful assistant';

    if (depth >= SubagentExecutorService.MAX_DEPTH) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return 'Error: Maximum subagent depth reached';
    }

    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    yield { type: 'subagent-start', subagentId, depth, role };

    const systemPrompt = this.buildSystemPrompt(params.systemPrompt);
    const result = await this.startStream(model, systemPrompt, prompt, parentAgent);

    const accumulatedText = yield* this.processStream(
      result,
      subagentId,
      depth,
      parentAgent,
      model,
    );

    yield { type: 'subagent-done', subagentId, depth, result: accumulatedText };
    return accumulatedText;
  }

  async *executeTeamStream(
    params: ExecuteTeamParams,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, objective, suggestedTasks, depth } = params;
    const leaderSystemPrompt = this.buildLeaderSystemPrompt(
      objective,
      suggestedTasks,
      params.leaderSystemPrompt,
    );

    return yield* this.executeSubagentStream({
      parentAgent,
      model,
      prompt: `Complete the following objective by coordinating subagents: ${objective}`,
      systemPrompt: leaderSystemPrompt,
      depth,
    });
  }

  private buildSystemPrompt(customPrompt?: string): string {
    const suffix =
      'You are a subagent spawned to complete a specific task. Focus exclusively on the task given to you and return a clear, complete result.';
    return customPrompt ? `${customPrompt}\n\n${suffix}` : `You are a helpful assistant. ${suffix}`;
  }

  private buildLeaderSystemPrompt(
    objective: string,
    suggestedTasks: string[],
    customPrompt?: string,
  ): string {
    const tasksFormatted = suggestedTasks.map((t, i) => `${i + 1}. ${t}`).join('\n');

    return `You are a team leader responsible for completing a complex objective by delegating work to subagents.

## Objective
${objective}

## Suggested Tasks (you may adjust, split, or reorganize these)
${tasksFormatted}

## Instructions
1. Analyze the objective and suggested tasks
2. Decide the execution strategy: which tasks to run in parallel, which sequentially
3. Use the spawn_subagent tool to delegate each task, providing clear instructions
4. After all subagents complete, synthesize their results into a cohesive final answer
5. Return ONLY the final synthesized result

${customPrompt || ''}`;
  }

  private buildToolsForDepth(parentAgent: AgentEntity, depth: number) {
    return this.toolSetBuilder.buildToolSet(parentAgent.toolPermissions ?? [], {
      currentDepth: depth,
      maxDepth: SubagentExecutorService.MAX_DEPTH,
      subagentToolNames: [...SUBAGENT_TOOL_NAMES],
    });
  }

  private async startStream(
    model: ModelEntity,
    systemPrompt: string,
    prompt: string,
    parentAgent: AgentEntity,
  ) {
    const tools = this.buildToolsForDepth(parentAgent, 0);
    const [userSettings, settingsErr] = await this.userSettingsService.getOrCreateDefault();
    if (settingsErr || !userSettings) {
      throw settingsErr ?? new Error('Failed to load user settings');
    }
    const settings = this.messageMapper.mapGenerationSettings(parentAgent, userSettings);

    return streamText({
      ...settings,
      model: this.modelProvider.getModelInstance(model),
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }],
      tools,
    });
  }

  private async *processStream(
    result: ReturnType<typeof streamText>,
    subagentId: string,
    depth: number,
    parentAgent: AgentEntity,
    model: ModelEntity,
  ): AsyncGenerator<SubagentStreamEvent, string> {
    let accumulatedText = '';

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'subagent-text-delta', subagentId, depth, text: chunk.text };
      } else if (
        chunk.type === 'tool-call' &&
        (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)
      ) {
        const toolArgs = this.extractToolArgs(chunk);
        const childResult = yield* this.handleSubagentToolCall(
          chunk.toolName,
          toolArgs,
          parentAgent,
          model,
          depth,
        );
        accumulatedText += `\n[Subagent result]: ${childResult}\n`;
      } else if (chunk.type === 'tool-call') {
        const toolArgs = this.extractToolArgs(chunk);
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: chunk.toolName,
          args: toolArgs,
        };
      }
    }

    return accumulatedText;
  }

  private async *handleSubagentToolCall(
    toolName: string,
    args: unknown,
    parentAgent: AgentEntity,
    model: ModelEntity,
    currentDepth: number,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const typedArgs = args as SubagentToolCallArgs;

    if (toolName === 'spawn_subagent') {
      if (!typedArgs.prompt) return '';
      return yield* this.executeSubagentStream({
        parentAgent,
        model,
        prompt: typedArgs.prompt,
        systemPrompt: typedArgs.systemPrompt,
        depth: currentDepth + 1,
      });
    }

    if (toolName === 'spawn_subagent_team') {
      if (!typedArgs.objective || !typedArgs.suggestedTasks) return '';
      return yield* this.executeTeamStream({
        parentAgent,
        model,
        objective: typedArgs.objective,
        suggestedTasks: typedArgs.suggestedTasks,
        leaderSystemPrompt: typedArgs.leaderSystemPrompt,
        depth: currentDepth + 1,
      });
    }

    return '';
  }

  private extractToolArgs(chunk: AppStreamToolCall & { input?: unknown }): unknown {
    return chunk.args ?? chunk.input;
  }
}
