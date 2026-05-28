import type { PackageSkill } from '@/server/lilka/packages/domain/types/package.types';
import type { TransactionContext } from './transaction-context.type';

/**
 * Port to persist a `PackageSkill` (with its files + optional group).
 * Implementation lives in `outbound/adapters/skill-importer.adapter.ts`
 * and is the only place `SkillEntity` / `SkillFileEntity` /
 * `SkillGroupEntity` are imported — keeping them out of the domain
 * use-case.
 */
export abstract class SkillImporterContract {
  abstract importSkill(skill: PackageSkill, ctx: TransactionContext): Promise<{ id: string }>;
}
