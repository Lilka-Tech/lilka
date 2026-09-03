import { Injectable } from '@nestjs/common';
import type { ToolSet } from 'ai';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import {
  type GenerateMemoryManagementTextInput,
  MemoryManagementAiContract,
  type RunMemoryManagementInput,
} from '../../domain/contracts/memory-management-ai.contract';

@Injectable()
export class MemoryManagementAiAdapter implements MemoryManagementAiContract {
  constructor(private readonly aiPort: AiPort) {}

  async run(input: RunMemoryManagementInput): Promise<void> {
    const { stepCountIs, streamText } = await loadAiRuntime();
    await this.withModelFallback(input.config, async (modelConfig) => {
      const model = await this.aiPort.getModelInstanceAsync(modelConfig);
      const result = streamText({
        model,
        system: input.config.systemPrompt,
        messages: [{ role: 'user', content: input.userPrompt }],
        tools: input.tools as ToolSet,
        temperature: input.config.temperature ?? 0.3,
        ...(input.config.reasoningEffort != null
          ? { providerOptions: { openai: { reasoningEffort: input.config.reasoningEffort }, anthropic: { reasoningEffort: input.config.reasoningEffort } } }
          : {}),
        stopWhen: stepCountIs(input.maxSteps),
      });

      await result.text;
    });
  }

  async generateText(input: GenerateMemoryManagementTextInput): Promise<string> {
    const { generateText } = await loadAiRuntime();
    return this.withModelFallback(input.config, async (modelConfig) => {
      const model = await this.aiPort.getModelInstanceAsync(modelConfig);
      const result = await generateText({
        model,
        ...(input.config.systemPrompt ? { system: input.config.systemPrompt } : {}),
        messages: [{ role: 'user', content: input.userPrompt }],
        temperature: input.config.temperature ?? 0.3,
        maxOutputTokens: input.maxOutputTokens,
        ...(input.config.reasoningEffort != null
          ? { providerOptions: { openai: { reasoningEffort: input.config.reasoningEffort }, anthropic: { reasoningEffort: input.config.reasoningEffort } } }
          : {}),
      });

      return result.text;
    });
  }

  private async withModelFallback<T>(config: RunMemoryManagementInput['config'], execute: (modelConfig: AiModelConfig) => Promise<T>): Promise<T> {
    const models = this.resolveModelSequence(config);
    let lastError: unknown;
    for (const [index, modelConfig] of models.entries()) {
      try {
        return await execute(modelConfig);
      } catch (error) {
        lastError = error;
        if (index < models.length - 1 && this.isRateLimitError(error)) continue;
        throw error;
      }
    }

    throw lastError instanceof Error ? lastError : new Error(this.errorMessage(lastError));
  }

  private resolveModelSequence(config: RunMemoryManagementInput['config']): AiModelConfig[] {
    const seen = new Set<string>();
    return [config.model, ...(config.fallbackModels ?? [])]
      .map((model) => model as AiModelConfig)
      .filter((model) => {
        const key = `${model.provider?.name ?? ''}:${model.name}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  private isRateLimitError(error: unknown): boolean {
    if (!error) return false;
    if (typeof error === 'object') {
      const record = error as Record<string, unknown>;
      if (record.status === 429 || record.statusCode === 429 || record.code === 429) return true;
      if (record.code === 'rate_limit_exceeded' || record.code === 'RESOURCE_EXHAUSTED') return true;
      if (this.isRateLimitError(record.cause) || this.isRateLimitError(record.error) || this.isRateLimitError(record.response)) return true;
    }
    const message = this.errorMessage(error).toLowerCase();
    return message.includes('429') || message.includes('rate limit') || message.includes('too many requests') || message.includes('quota exceeded');
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim()) return error.message;
    if (typeof error === 'string') return error;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
}
