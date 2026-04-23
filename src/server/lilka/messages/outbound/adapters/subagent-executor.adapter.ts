import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { streamText, type ToolSet } from 'ai';
import { PinoLogger } from 'nestjs-pino';
import { AiPort } from '@/server/shared/ports/ai.port';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from '../../domain/contracts/user-settings.contract';
import type { AgentSnapshot } from '../../domain/types/agent-snapshot.type';
import type { ModelSnapshot } from '../../domain/types/model-snapshot.type';
import type { SubagentStreamEvent } from '../../domain/types/stream-events';
import type { ExecuteSubagentParams, ExecuteTeamParams, SubagentToolCallArgs } from '../../domain/types/subagent-executor.type';
import { SUBAGENT_TOOL_NAMES } from '../../domain/types/subagent-tools.const';

@Injectable()
export class SubagentExecutorAdapter implements SubagentExecutorContract {
  static readonly MAX_DEPTH = 3;

  constructor(
    private readonly logger: PinoLogger,
    private readonly aiPort: AiPort,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly userSettingsService: UserSettingsContract,
  ) {}

  async *executeSubagentStream(params: ExecuteSubagentParams): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, prompt, systemPrompt, depth } = params;
    const subagentId = randomUUID();

    if (depth >= SubagentExecutorAdapter.MAX_DEPTH) {
      this.logger.warn(`Max depth reached: ${depth} for subagent ${subagentId}`);
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return 'Error: Maximum subagent depth reached';
    }

    this.logger.info(`Starting subagent ${subagentId} at depth ${depth}`);
    yield { type: 'subagent-start', subagentId, depth, role: systemPrompt };

    const result = await this.startStream(model, systemPrompt, prompt, parentAgent);
    const accumulatedText = yield* this.processStream(result, subagentId, depth, parentAgent, model);

    yield { type: 'subagent-done', subagentId, depth, result: accumulatedText };
    return accumulatedText;
  }

  async *executeTeamStream(params: ExecuteTeamParams): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, objective, suggestedTasks, leaderSystemPrompt, depth } = params;
    const tasksFormatted = suggestedTasks.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const prompt = `## Objective\n${objective}\n\n## Suggested Tasks\n${tasksFormatted}`;

    return yield* this.executeSubagentStream({
      parentAgent,
      model,
      prompt,
      systemPrompt: leaderSystemPrompt,
      depth,
    });
  }

  private buildToolsForDepth(parentAgent: AgentSnapshot, depth: number): ToolSet {
    return this.toolSetBuilder.buildToolSet(parentAgent.toolPermissions ?? [], {
      currentDepth: depth,
      maxDepth: SubagentExecutorAdapter.MAX_DEPTH,
      subagentToolNames: [...SUBAGENT_TOOL_NAMES],
    }) as ToolSet;
  }

  private async startStream(model: ModelSnapshot, systemPrompt: string, prompt: string, parentAgent: AgentSnapshot) {
    const tools = this.buildToolsForDepth(parentAgent, 0);
    const [userSettings, settingsErr] = await this.userSettingsService.getOrCreateDefault();
    if (settingsErr || !userSettings) {
      throw settingsErr ?? new Error('Failed to load user settings');
    }
    return streamText({
      temperature: parentAgent?.temperature ?? userSettings?.defaultTemperature,
      maxOutputTokens: parentAgent?.maxTokens ?? userSettings?.defaultMaxTokens,
      topP: parentAgent?.topP ?? userSettings?.defaultTopP,
      presencePenalty: parentAgent?.presencePenalty ?? userSettings?.defaultPresencePenalty,
      frequencyPenalty: parentAgent?.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
      abortSignal: AbortSignal.timeout(userSettings?.defaultTimeout),
      model: this.aiPort.getModelInstance(model),
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }],
      tools,
    });
  }

  private async *processStream(
    result: ReturnType<typeof streamText>,
    subagentId: string,
    depth: number,
    parentAgent: AgentSnapshot,
    model: ModelSnapshot,
  ): AsyncGenerator<SubagentStreamEvent, string> {
    let accumulatedText = '';

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'subagent-text-delta', subagentId, depth, text: chunk.text };
      } else if (chunk.type === 'tool-call' && (SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) {
        const childResult = yield* this.handleSubagentToolCall(chunk.toolName, chunk.input, parentAgent, model, depth);
        accumulatedText += `\n[Subagent result]: ${childResult}\n`;
      } else if (chunk.type === 'tool-call') {
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: chunk.toolName,
          args: chunk.input,
        };
      }
    }

    return accumulatedText;
  }

  private async *handleSubagentToolCall(
    toolName: string,
    args: unknown,
    parentAgent: AgentSnapshot,
    model: ModelSnapshot,
    currentDepth: number,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const typedArgs = args as SubagentToolCallArgs;

    if (toolName === 'spawn_subagent') {
      if (!typedArgs.prompt || !typedArgs.systemPrompt) return '';
      return yield* this.executeSubagentStream({
        parentAgent,
        model,
        prompt: typedArgs.prompt,
        systemPrompt: typedArgs.systemPrompt,
        depth: currentDepth + 1,
      });
    }

    if (toolName === 'spawn_subagent_team') {
      if (!typedArgs.objective || !typedArgs.suggestedTasks || !typedArgs.leaderSystemPrompt) return '';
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
}
