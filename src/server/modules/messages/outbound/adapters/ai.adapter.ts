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
import { AiPort } from '../ports/ai.port';
import type { GenerationSettings } from '../types/ai-settings.type';

@Injectable()
export class AiAdapter implements AiContract {
  constructor(
    private readonly aiPort: AiPort,
    private readonly toolRegistry: ToolRegistry,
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
  }): AsyncGenerator<TextStreamPart<ToolSet>, string, unknown> {
    const tools: Record<string, any> = {};

    if (agent.toolPermissions?.length > 0) {
      for (const permission of agent.toolPermissions) {
        const toolName = permission.tool?.name;
        if (!toolName) continue;

        const registeredTool = this.toolRegistry.get(toolName);
        if (registeredTool) {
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
      if (chunk.type === 'text-delta') {
        accumulatedText += chunk.text;
      }

      yield chunk;
    }

    return accumulatedText;
  }
}
