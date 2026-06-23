import { Injectable } from '@nestjs/common';
import { stepCountIs, streamText, type ToolSet } from 'ai';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import { type RunSignalEvaluationInput, SignalEvaluationAiContract } from '../../domain/contracts/signal-evaluation-ai.contract';

@Injectable()
export class SignalEvaluationAiAdapter implements SignalEvaluationAiContract {
  constructor(private readonly aiPort: AiPort) {}

  async run(input: RunSignalEvaluationInput): Promise<void> {
    const model = await this.aiPort.getModelInstanceAsync(input.config.model as AiModelConfig);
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
      abortSignal: this.buildAbortSignal(input.timeoutMs, input.abortSignal),
    });

    await result.text;
  }

  private buildAbortSignal(timeoutMs?: number, abortSignal?: AbortSignal): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (timeoutMs && timeoutMs > 0) signals.push(AbortSignal.timeout(timeoutMs));
    if (abortSignal) signals.push(abortSignal);
    if (signals.length === 0) return undefined;
    if (signals.length === 1) return signals[0];
    return AbortSignal.any(signals);
  }
}
