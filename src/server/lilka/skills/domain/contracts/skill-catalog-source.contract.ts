import type { SkillCatalogResult, SkillCatalogSource } from '../dtos/skill-catalog.dto';

export type SkillCatalogSearchOptions = {
  query: string;
  limit: number;
  includeFiles: boolean;
};

export type SkillCatalogInstallResult = {
  skillId: string | null;
};

export abstract class SkillCatalogSourceContract {
  abstract readonly source: SkillCatalogSource;
  abstract search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]>;
  abstract install(ref: string): Promise<SkillCatalogInstallResult>;
}
