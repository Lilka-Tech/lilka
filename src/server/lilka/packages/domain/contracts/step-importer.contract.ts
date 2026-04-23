import type { PackageStep, StepImporterRefs } from '../dtos/package.dto';
import type { TransactionContext } from './transaction-context.type';

export abstract class StepImporterContract {
  abstract importStep(step: PackageStep, ctx: TransactionContext, refs: StepImporterRefs): Promise<{ id: string }>;
  abstract linkReturnToStep(stepId: string, returnToStepId: string, ctx: TransactionContext): Promise<void>;
}
