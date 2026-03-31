import { Injectable } from '@nestjs/common';
import {
  jsonSchema,
  type ModelMessage,
  streamText,
  type TextStreamPart,
  type Tool,
  ToolSet,
  tool,
} from 'ai';
import type { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { ToolRegistry } from '@/server/modules/tools/outbound/ports/tool.registry';
import type { AgentEntity } from '../../../agents/domain/entities/agent.entity';
import type { AiContract } from '../../domain/contracts/ai.contract';
import { SubagentExecutorService } from '../../domain/services/subagent-executor.service';
import { AiPort } from '../ports/ai.port';
import type { GenerationSettings } from '../types/ai-settings.type';
import type { SubagentStreamEvent } from '../types/subagent.type';

@Injectable()
export class AiAdapter implements AiContract {
  constructor(
    private readonly aiPort: AiPort,
    private readonly toolRegistry: ToolRegistry,
    private readonly subagentExecutor: SubagentExecutorService,
  ) {}

  public async *generateStream({
    agent,
    settings,
    message,
    model,
  }: {
    agent: AgentEntity;
    settings: GenerationSettings;
    message: ModelMessage[];
    model: ModelEntity;
  }): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const tools: Record<string, any> = {};

    if (agent.toolPermissions?.length > 0) {
      for (const permission of agent.toolPermissions) {
        const toolName = permission.tool?.name;
        if (!toolName) continue;

        const registeredTool = this.toolRegistry.get(toolName);
        if (!registeredTool) continue;

        // Schema-only tools (subagent tools) — no execute, will be intercepted
        if (!registeredTool.execute) {
          tools[toolName] = tool({
            description: registeredTool.description,
            inputSchema: jsonSchema<any>(registeredTool.parametersSchema),
          });
          continue;
        }

        const toolConfig: Tool<unknown, unknown> = {
          description: registeredTool.description,
          inputSchema: jsonSchema<any>(registeredTool.parametersSchema),
          execute: registeredTool.execute,
        };

        if (permission.needsApproval) {
          toolConfig.needsApproval = true;
        }

        tools[toolName] = tool(toolConfig);
      }
    }

    const result = streamText({
      model: this.aiPort.getModelInstance(model),
      system: agent.systemPrompt,
      messages: message,
      temperature: settings.temperature,
      topP: settings.topP,
      maxOutputTokens: settings.maxTokens,
      abortSignal: AbortSignal.timeout(settings.timeout),
      toolChoice: settings.toolChoice,
      tools,
    });

    let accumulatedText = '';

    for await (const chunk of result.fullStream) {
      if (chunk.type === 'finish' && chunk.usage) {
        yield {
          type: 'agent-usage',
          agentId: agent.id,
          modelId: model.id,
          promptTokens: chunk.usage.promptTokens || 0,
          completionTokens: chunk.usage.completionTokens || 0,
          totalTokens: chunk.usage.totalTokens || 0,
        };
        yield chunk;
      } else if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
        yield chunk;
      } else if (
        chunk.type === 'tool-call' &&
        SubagentExecutorService.SUBAGENT_TOOL_NAMES.includes(chunk.toolName)
      ) {
        // Intercept subagent tool calls — execute manually with streaming
        const typedArgs = ('args' in chunk ? chunk.args : (chunk as any).input) as Record<
          string,
          any
        >;

        if (chunk.toolName === 'spawn_subagent') {
          const subStream = this.subagentExecutor.executeSubagentStream({
            parentAgent: agent,
            model,
            prompt: typedArgs.prompt,
            systemPrompt: typedArgs.systemPrompt,
            depth: 1,
          });

          let subResult = '';
          for await (const subEvent of subStream) {
            yield subEvent;
            if (subEvent.type === 'subagent-done') {
              subResult = subEvent.result;
            }
          }
          accumulatedText += `\n[Subagent result]: ${subResult}\n`;
        } else if (chunk.toolName === 'spawn_subagent_team') {
          const teamStream = this.subagentExecutor.executeTeamStream({
            parentAgent: agent,
            model,
            objective: typedArgs.objective,
            suggestedTasks: typedArgs.suggestedTasks,
            leaderSystemPrompt: typedArgs.leaderSystemPrompt,
            depth: 1,
          });

          let teamResult = '';
          for await (const subEvent of teamStream) {
            yield subEvent;
            if (subEvent.type === 'subagent-done') {
              teamResult = subEvent.result;
            }
          }
          accumulatedText += `\n[Team result]: ${teamResult}\n`;
        }
      } else {
        yield chunk;
      }
    }

    return accumulatedText;
  }
}
