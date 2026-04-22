import type { PackageStep } from '../types/package.types';
import type { TransactionContext } from './transaction-context.type';

export interface StepImporterRefs {
  agencyId: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
}

export abstract class StepImporterContract {
  abstract importStep(step: PackageStep, ctx: TransactionContext, refs: StepImporterRefs): Promise<{ id: string }>;
  /** Second pass: wire `returnToStepId` once all step rows exist. */
  abstract linkReturnToStep(stepId: string, returnToStepId: string, ctx: TransactionContext): Promise<void>;
}
