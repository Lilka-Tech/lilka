import { Injectable } from '@nestjs/common';
import { SelfImprovementAgentContract } from '../../domain/contracts/self-improvement-agent.contract';
import { type SignalEvaluationConfig, SignalEvaluationConfigContract } from '../../domain/contracts/signal-evaluation-ai.contract';
import { SIGNAL_EVALUATION_HARNESS_PROMPT, SIGNAL_EVALUATION_HARNESS_VERSION } from '../seed/signal-evaluation-harness.prompt';

@Injectable()
export class SelfImprovementSignalEvaluationConfigAdapter implements SignalEvaluationConfigContract {
  constructor(private readonly selfImprovementAgent: SelfImprovementAgentContract) {}

  async query(): Promise<SignalEvaluationConfig | null> {
    const agent = await this.selfImprovementAgent.query();
    if (!agent?.model) return null;

    return {
      model: this.selfImprovementAgent.toModelConfig(agent.model),
      systemPrompt: this.withHarness(agent.systemPrompt),
      temperature: agent.temperature,
      reasoningEffort: agent.reasoningEffort,
    };
  }

  private withHarness(systemPrompt: string): string {
    const prompt = systemPrompt.trim();
    if (prompt.includes(SIGNAL_EVALUATION_HARNESS_VERSION)) return prompt;
    return `${prompt}\n\n${SIGNAL_EVALUATION_HARNESS_PROMPT}`;
  }
}
