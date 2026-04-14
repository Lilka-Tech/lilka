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
  ) {
    this.logger.setContext(CreateStepUseCase.name);
  }

  async execute(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`Creating step: ${data.name}`);
    await this.qualityGateValidator.validateQualityGate(data);
    const result = await this.stepRepository.create(data);
    this.eventPublisher.publish('step.created', result);
    return result;
  }
}
