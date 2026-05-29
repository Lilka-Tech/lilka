import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial, QueryDeepPartialEntity } from 'typeorm';
import type { PackageStep } from '@/server/lilka/packages/domain/types/package.types';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { StepImporterContract, type StepImporterRefs } from '../../domain/contracts/step-importer.contract';
import type { TransactionContext } from '../../domain/contracts/transaction-context.type';

@Injectable()
export class StepImporterAdapter implements StepImporterContract {
  constructor(
    @InjectPinoLogger(StepImporterAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async importStep(step: PackageStep, ctx: TransactionContext, refs: StepImporterRefs): Promise<{ id: string }> {
    this.logger.info(`input=${JSON.stringify({ name: step.name, agencyId: refs.agencyId, order: step.order })}`);
    const stepRepo = ctx.getRepository(StepEntity);
    const draft = stepRepo.create({
      name: step.name,
      description: step.description ?? undefined,
      order: step.order,
      isQualityGate: step.isQualityGate,
      maxRetries: step.maxRetries,
      numberOfReexecutions: step.numberOfReexecutions ?? undefined,
      agencyId: refs.agencyId as UUID,
      agentId: (refs.agentId as UUID | null) ?? undefined,
      subAgencyId: (refs.subAgencyId as UUID | null) ?? undefined,
      parentId: (refs.parentId as UUID | null) ?? undefined,
    } as DeepPartial<StepEntity>);
    const saved = await stepRepo.save(draft);
    this.logger.info(`completed id=${saved.id}`);
    return { id: saved.id };
  }

  async linkReturnToStep(stepId: string, returnToStepId: string, ctx: TransactionContext): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ stepId, returnToStepId })}`);
    const stepRepo = ctx.getRepository(StepEntity);
    await stepRepo.update(stepId as UUID, { returnToStepId: returnToStepId as UUID } as QueryDeepPartialEntity<StepEntity>);
    this.logger.info('completed');
  }
}
