import type { PackageStep } from '@/server/lilka/packages/domain/types/package.types';
import type { TransactionContext } from './transaction-context.type';

export type StepImporterRefs = {
  agencyId: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
};

export abstract class StepImporterContract {
  abstract importStep(step: PackageStep, ctx: TransactionContext, refs: StepImporterRefs): Promise<{ id: string }>;
  abstract linkReturnToStep(stepId: string, returnToStepId: string, ctx: TransactionContext): Promise<void>;
}
