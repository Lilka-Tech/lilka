import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeleteResult } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class DeleteStepUseCase {
  constructor(
    @InjectPinoLogger(DeleteStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agencyRepository: AgencyRepository,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(id)) : this.executeCoordinated(id);
  }

  private async executeCoordinated(id: string): Promise<DeleteResult> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const step = await this.stepRepository.findById(id);
      this.assertDeletableStep(step);
      await this.detachParallelChildren(id);
      if (step) await this.clearAgencyReferences(step.agencyId, step.id);
      const result = await this.stepRepository.delete(id);
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      await this.handleDeleteError(id, error);
      throw error;
    }
  }

  private assertDeletableStep(step: { name: string; stepKind?: string | null } | null): void {
    if (step?.stepKind === 'final' || step?.stepKind === 'fail') {
      throw new Error(`Cannot delete the mandatory "${step.name}" station from a line.`);
    }
  }

  private async detachParallelChildren(parentId: string): Promise<void> {
    // Detach parallel children first to satisfy SQLite's self-referential parentId FK.
    const children = await this.stepRepository.findChildrenByParentId(parentId);
    await Promise.all(children.map((child) => this.stepRepository.update({ id: child.id, parentId: null })));
  }

  private async clearAgencyReferences(agencyId: UUID, deletedStepId: string): Promise<void> {
    const agency = await this.agencyRepository.findById(agencyId);
    if (agency.entryStepId === deletedStepId) {
      await this.agencyRepository.update(agencyId, { entryStepId: null });
    }
    for (const source of agency.steps ?? []) {
      await this.clearStepReference(source, deletedStepId);
    }
  }

  private async clearStepReference(
    source: { id: string; allowedNextStepIds?: string[] | null; returnStepId?: string | null },
    deletedStepId: string,
  ): Promise<void> {
    const allowedNext = source.allowedNextStepIds ?? [];
    const hasNextRef = allowedNext.includes(deletedStepId);
    const hasReturnRef = source.returnStepId === deletedStepId;
    if (!hasNextRef && !hasReturnRef) return;
    await this.stepRepository.update({
      id: source.id,
      ...(hasNextRef ? { allowedNextStepIds: allowedNext.filter((targetId) => targetId !== deletedStepId) } : {}),
      ...(hasReturnRef ? { returnStepId: null } : {}),
    });
  }

  private async handleDeleteError(id: string, error: unknown): Promise<void> {
    if (this.isRestrictForeignKeyError(error)) {
      const step = await this.stepRepository.findById(id);
      const message = `Cannot delete station "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`;
      this.logger.error(`error=${message}`);
      throw new Error(message);
    }
    this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
  }

  private isRestrictForeignKeyError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;
    const code = (error as { code?: unknown }).code;
    if (code === '23503') return true;
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' && message.includes('RESTRICT');
  }
}
