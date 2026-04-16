import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { StepEntity } from '../entities/step.entity';
import { StepRepository, type StepUpdateData } from '../repositories/step.repository';
import { QualityGateValidator } from '../validators/quality-gate.validator';

@Injectable()
export class UpdateStepUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly qualityGateValidator: QualityGateValidator,
  ) {}

  async execute(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      await this.qualityGateValidator.validateQualityGate(data);
      if (data.order !== undefined) {
        await this.qualityGateValidator.validateReorderDoesNotBreakQualityGates(data.id, data.order);
      }
      const result = await this.stepRepository.update(data);
      if (result) this.eventPublisher.publish('step.updated', result);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
