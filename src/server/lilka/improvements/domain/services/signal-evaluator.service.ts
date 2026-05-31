import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { SignalEvaluationAiContract, SignalEvaluationConfigContract } from '../contracts/signal-evaluation-ai.contract';
import { SignalEvaluationToolSetContract, type SubmittedProposal } from '../contracts/signal-evaluation-tool-set.contract';
import type { ImprovementSignalEntity } from '../entities/improvement-signal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class SignalEvaluatorService {
  constructor(
    @InjectPinoLogger(SignalEvaluatorService.name)
    private readonly logger: PinoLogger,
    private readonly evaluationConfig: SignalEvaluationConfigContract,
    private readonly evaluationAi: SignalEvaluationAiContract,
    private readonly repository: ImprovementRepository,
    private readonly evaluatorToolSet: SignalEvaluationToolSetContract,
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
    const config = await this.evaluationConfig.query();
    if (!config) {
      this.logger.warn('Signal evaluation has no model configured, skipping evaluation');
      return [];
    }

    const firstSignal = signals[0];
    const { tools, proposals } = this.evaluatorToolSet.build(firstSignal.scopeType, firstSignal.scopeId ?? null, firstSignal.id);
    const signalIds = signals.map((s) => s.id);

    const userPrompt = this.formatSignalsPrompt(signals);

    try {
      await this.evaluationAi.run({
        config,
        userPrompt,
        tools,
        maxSteps: 15,
      });

      await this.repository.markSignalsAsProcessed(signalIds);
      this.logger.info(`Evaluation complete: ${proposals.length} proposals created`);
      return proposals;
    } catch (error) {
      this.logger.error(`Evaluation failed: ${error instanceof Error ? error.message : String(error)}`);
      if (proposals.length > 0) {
        await this.repository.markSignalsAsProcessed(signalIds);
        this.logger.warn(`Evaluation failed after ${proposals.length} proposals were created; marked signals as processed to avoid duplicate proposals`);
        return proposals;
      }
      return [];
    }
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
