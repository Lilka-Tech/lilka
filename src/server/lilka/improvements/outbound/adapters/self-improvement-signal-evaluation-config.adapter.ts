import { Injectable } from '@nestjs/common';
import { SelfImprovementAgentContract } from '../../domain/contracts/self-improvement-agent.contract';
import { type SignalEvaluationConfig, SignalEvaluationConfigContract } from '../../domain/contracts/signal-evaluation-ai.contract';

@Injectable()
export class SelfImprovementSignalEvaluationConfigAdapter implements SignalEvaluationConfigContract {
  constructor(private readonly selfImprovementAgent: SelfImprovementAgentContract) {}

  async query(): Promise<SignalEvaluationConfig | null> {
    const agent = await this.selfImprovementAgent.query();
    if (!agent?.model) return null;

    return {
      model: this.selfImprovementAgent.toModelConfig(agent.model),
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature,
      reasoningEffort: agent.reasoningEffort,
    };
  }
}
