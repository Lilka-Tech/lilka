import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { SignalEvaluatorService } from '../services/signal-evaluator.service';

@Injectable()
export class CreateImprovementSignalUseCase {
  constructor(
    private readonly repository: ImprovementRepository,
    @InjectPinoLogger(CreateImprovementSignalUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly evaluator?: SignalEvaluatorService,
  ) {}

  async execute(input: Parameters<ImprovementRepository['createSignal']>[0]) {
    const signal = await this.repository.createSignal({ ...input, scopeId: input.scopeId ?? null });

    if (this.evaluator && signal.type === ImprovementSignalType.MANUAL_FEEDBACK) {
      this.evaluator.evaluateSignal(signal).catch((err) => {
        this.logger.warn(`Immediate evaluation failed for signal ${signal.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
    }

    return signal;
  }
}
