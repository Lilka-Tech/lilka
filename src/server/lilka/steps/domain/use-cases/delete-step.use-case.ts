import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class DeleteStepUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {
    this.logger.setContext(DeleteStepUseCase.name);
  }

  async execute(id: string): Promise<DeleteResult> {
    this.logger.info(`Deleting step: ${id}`);
    try {
      const result = await this.stepRepository.delete(id);
      this.eventPublisher.publish('step.deleted', id);
      return result;
    } catch (error) {
      if (this.isRestrictForeignKeyError(error)) {
        const step = await this.stepRepository.findById(id);
        throw new Error(
          `Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`,
        );
      }
      throw error;
    }
  }

  private isRestrictForeignKeyError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;
    const code = (error as { code?: unknown }).code;
    if (code === '23503') return true;
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' && message.includes('RESTRICT');
  }
}
