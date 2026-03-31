import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { jsonSchema, streamText, tool } from 'ai';
import type { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { ToolRegistry } from '@/server/modules/tools/outbound/ports/tool.registry';
import { UserSettingsService } from '@/server/modules/user-settings/domain/services/user-settings.service';
import { AiPort } from '../../outbound/ports/ai.port';
import type { GenerationSettings } from '../../outbound/types/ai-settings.type';
import type { SubagentStreamEvent } from '../../outbound/types/subagent.type';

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

@Injectable()
export class SubagentExecutorService {
  static readonly MAX_DEPTH = 3;
  static readonly SUBAGENT_TOOL_NAMES = ['spawn_subagent', 'spawn_subagent_team'];

  constructor(
    private readonly aiPort: AiPort,
    private readonly toolRegistry: ToolRegistry,
    private readonly userSettingsService: UserSettingsService,
  ) {}

  async *executeSubagentStream(
    params: ExecuteSubagentParams,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, prompt, depth } = params;
    const subagentId = randomUUID();
    const role = params.systemPrompt || 'Helpful assistant';

    if (depth >= SubagentExecutorService.MAX_DEPTH) {
      yield { type: 'subagent-error', subagentId, depth, error: 'Maximum subagent depth reached' };
      return 'Error: Maximum subagent depth reached';
    }

    yield { type: 'subagent-start', subagentId, depth, role };

    const systemPrompt = params.systemPrompt
      ? `${params.systemPrompt}\n\nYou are a subagent spawned to complete a specific task. Focus exclusively on the task given to you and return a clear, complete result.`
      : 'You are a helpful assistant. You are a subagent spawned to complete a specific task. Focus exclusively on the task given to you and return a clear, complete result.';

    const tools = this.buildTools(parentAgent, depth);
    const settings = await this.getGenerationSettings(parentAgent);

    const result = streamText({
      model: this.aiPort.getModelInstance(model),
      system: systemPrompt,
      messages: [{ role: 'user', content: prompt }],
      temperature: settings.temperature,
      topP: settings.topP,
      maxOutputTokens: settings.maxTokens,
      abortSignal: AbortSignal.timeout(settings.timeout),
      tools,
    });

    let accumulatedText = '';

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield { type: 'subagent-text-delta', subagentId, depth, text: chunk.text };
      } else if (
        chunk.type === 'tool-call' &&
        SubagentExecutorService.SUBAGENT_TOOL_NAMES.includes(chunk.toolName)
      ) {
        const toolArgs = 'args' in chunk ? chunk.args : (chunk as any).input;
        const childResult = yield* this.handleSubagentToolCall(
          chunk.toolName,
          toolArgs,
          parentAgent,
          model,
          depth,
        );
        accumulatedText += `\n[Subagent result]: ${childResult}\n`;
      } else if (chunk.type === 'tool-call') {
        const toolArgs = 'args' in chunk ? chunk.args : (chunk as any).input;
        yield {
          type: 'subagent-tool-call',
          subagentId,
          depth,
          toolName: chunk.toolName,
          args: toolArgs,
        };
      }
    }

    yield { type: 'subagent-done', subagentId, depth, result: accumulatedText };
    return accumulatedText;
  }

  async *executeTeamStream(
    params: ExecuteTeamParams,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const { parentAgent, model, objective, suggestedTasks, depth } = params;

    const tasksFormatted = suggestedTasks.map((t, i) => `${i + 1}. ${t}`).join('\n');

    const leaderSystemPrompt = `You are a team leader responsible for completing a complex objective by delegating work to subagents.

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

${params.leaderSystemPrompt || ''}`;

    return yield* this.executeSubagentStream({
      parentAgent,
      model,
      prompt: `Complete the following objective by coordinating subagents: ${objective}`,
      systemPrompt: leaderSystemPrompt,
      depth,
    });
  }

  private async *handleSubagentToolCall(
    toolName: string,
    args: unknown,
    parentAgent: AgentEntity,
    model: ModelEntity,
    currentDepth: number,
  ): AsyncGenerator<SubagentStreamEvent, string, unknown> {
    const typedArgs = args as Record<string, any>;

    if (toolName === 'spawn_subagent') {
      return yield* this.executeSubagentStream({
        parentAgent,
        model,
        prompt: typedArgs.prompt,
        systemPrompt: typedArgs.systemPrompt,
        depth: currentDepth + 1,
      });
    }

    if (toolName === 'spawn_subagent_team') {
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

  private buildTools(parentAgent: AgentEntity, depth: number): Record<string, any> {
    const tools: Record<string, any> = {};

    if (parentAgent.toolPermissions?.length > 0) {
      for (const permission of parentAgent.toolPermissions) {
        const toolName = permission.tool?.name;
        if (!toolName) continue;

        // Skip subagent tools based on depth rules
        if (SubagentExecutorService.SUBAGENT_TOOL_NAMES.includes(toolName)) {
          // Workers (at max depth - 1) don't get subagent tools
          if (depth + 1 >= SubagentExecutorService.MAX_DEPTH) continue;
          // No nested teams
          if (toolName === 'spawn_subagent_team' && depth > 0) continue;
          // Schema-only — will be intercepted
          const registeredTool = this.toolRegistry.get(toolName);
          if (registeredTool) {
            tools[toolName] = tool({
              description: registeredTool.description,
              inputSchema: jsonSchema<any>(registeredTool.parametersSchema),
            });
          }
          continue;
        }

        const registeredTool = this.toolRegistry.get(toolName);
        if (registeredTool?.execute) {
          tools[toolName] = tool({
            description: registeredTool.description,
            inputSchema: jsonSchema<any>(registeredTool.parametersSchema),
            execute: registeredTool.execute!,
          });
        }
      }
    }

    return tools;
  }

  private async getGenerationSettings(agent: AgentEntity): Promise<GenerationSettings> {
    const userSettings = await this.userSettingsService.queryUserSettings();
    return {
      temperature: agent.temperature ?? userSettings?.defaultTemperature,
      maxTokens: agent.maxTokens ?? userSettings?.defaultMaxTokens,
      topP: agent.topP ?? userSettings?.defaultTopP,
      presencePenalty: agent.presencePenalty ?? userSettings?.defaultPresencePenalty,
      frequencyPenalty: agent.frequencyPenalty ?? userSettings?.defaultFrequencyPenalty,
      timeout: userSettings?.defaultTimeout,
    };
  }
}
