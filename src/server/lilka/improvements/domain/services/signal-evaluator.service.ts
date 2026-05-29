import { Injectable } from '@nestjs/common';
import { stepCountIs, streamText } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';
import { SELF_IMPROVEMENT_AGENT_NAME } from '../../outbound/seed/self-improvement-agent.seed';
import type { ImprovementSignalEntity } from '../entities/improvement-signal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { EvaluatorToolSetService, type SubmittedProposal } from './evaluator-tool-set.service';

@Injectable()
export class SignalEvaluatorService {
  constructor(
    @InjectPinoLogger(SignalEvaluatorService.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly aiPort: AiPort,
    private readonly repository: ImprovementRepository,
    private readonly evaluatorToolSet: EvaluatorToolSetService,
  ) {}

  async evaluateConversation(conversationId: UUID): Promise<SubmittedProposal[]> {
    const signals = await this.repository.findUnprocessedSignals({ conversationId });
    if (signals.length === 0) return [];
    this.logger.info(`Evaluating ${signals.length} signals for conversation ${conversationId}`);
    return this.evaluate(signals);
  }

  async evaluateTask(taskId: UUID): Promise<SubmittedProposal[]> {
    const signals = await this.repository.findUnprocessedSignals({ taskId });
    if (signals.length === 0) return [];
    this.logger.info(`Evaluating ${signals.length} signals for task ${taskId}`);
    return this.evaluate(signals);
  }

  async evaluateSignal(signal: ImprovementSignalEntity): Promise<SubmittedProposal[]> {
    this.logger.info(`Evaluating single signal ${signal.id}`);
    return this.evaluate([signal]);
  }

  private async evaluate(signals: ImprovementSignalEntity[]): Promise<SubmittedProposal[]> {
    const agent = await this.resolveAgent();
    if (!agent?.model) {
      this.logger.warn('Self-Improvement agent has no model configured, skipping evaluation');
      return [];
    }

    const firstSignal = signals[0];
    const { tools, proposals } = this.evaluatorToolSet.build(firstSignal.scopeType, firstSignal.scopeId ?? null, firstSignal.id);

    const userPrompt = this.formatSignalsPrompt(signals);

    try {
      const result = streamText({
        model: this.aiPort.getModelInstance(this.toModelConfig(agent.model)),
        system: agent.systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        tools,
        temperature: agent.temperature ?? 0.3,
        ...(agent.reasoningEffort != null
          ? { providerOptions: { openai: { reasoningEffort: agent.reasoningEffort }, anthropic: { reasoningEffort: agent.reasoningEffort } } }
          : {}),
        stopWhen: stepCountIs(15),
      });

      await result.text;

      await this.repository.markSignalsAsProcessed(signals.map((s) => s.id));
      this.logger.info(`Evaluation complete: ${proposals.length} proposals created`);
      return proposals;
    } catch (error) {
      this.logger.error(`Evaluation failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  private async resolveAgent() {
    const agents = await this.agentRepository.findAllAgents();
    return agents.find((a) => a.name === SELF_IMPROVEMENT_AGENT_NAME) ?? null;
  }

  private toModelConfig(model: {
    name: string;
    provider?: { name?: string; apiKey?: string; baseUrl?: string; authFields?: unknown[] } | null;
  }): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
  }

  private formatSignalsPrompt(signals: ImprovementSignalEntity[]): string {
    const formatted = signals
      .map((s, i) =>
        [
          `## Signal ${i + 1}`,
          `- Type: ${s.type}`,
          `- Scope: ${s.scopeType}${s.scopeId ? ` (${s.scopeId})` : ''}`,
          `- Source: ${s.source ?? 'unknown'}`,
          s.conversationId ? `- Conversation: ${s.conversationId}` : null,
          s.taskId ? `- Task: ${s.taskId}` : null,
          `- Content: ${s.content}`,
          s.metadata ? `- Metadata: ${JSON.stringify(s.metadata)}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n');

    return `Analyze the following interaction signals and propose improvements if warranted.\n\n${formatted}`;
  }
}
