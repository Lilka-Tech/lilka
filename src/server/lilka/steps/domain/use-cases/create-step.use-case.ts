import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import type { StepEntity } from '../entities/step.entity';
import { type StepCreateData, StepRepository } from '../repositories/step.repository';
import { QualityGateValidator } from '../validators/quality-gate.validator';

@Injectable()
export class CreateStepUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly qualityGateValidator: QualityGateValidator,
  ) {}

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
      await this.qualityGateValidator.validateQualityGate(data);
      const result = await this.stepRepository.create(data);
      this.eventPublisher.publish('step.created', result);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
