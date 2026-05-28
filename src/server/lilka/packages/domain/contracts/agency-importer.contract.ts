import type { PackageAgency } from '@/server/lilka/packages/domain/types/package.types';
import type { TransactionContext } from './transaction-context.type';

/**
 * Creates the agency row only. Step persistence + nested sub-agency
 * recursion is orchestrated by the use-case so that cross-module
 * coordination (resolving `agentIdMap` / `stepIdMap`) stays in one
 * place.
 */
export abstract class AgencyImporterContract {
  abstract importAgency(agency: PackageAgency, ctx: TransactionContext): Promise<{ id: string }>;
}
