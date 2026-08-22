import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';

import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class DeleteStepUseCase {
  constructor(
    @InjectPinoLogger(DeleteStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const step = await this.stepRepository.findById(id);
      if (step?.stepKind === 'final') {
        throw new Error(`Cannot delete the mandatory "${step.name}" step from an agency.`);
      }

      // A parent can be deleted without destroying independently persisted
      // parallel-agent children. Detach them first to satisfy SQLite's
      // self-referential parentId foreign key.
      const children = await this.stepRepository.findChildrenByParentId(id);
      await Promise.all(children.map((child) => this.stepRepository.update({ id: child.id, parentId: null })));

      const result = await this.stepRepository.delete(id);
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      if (this.isRestrictForeignKeyError(error)) {
        const step = await this.stepRepository.findById(id);
        this.logger.error(
          `error=Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`,
        );
        throw new Error(`Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`);
      }
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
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
