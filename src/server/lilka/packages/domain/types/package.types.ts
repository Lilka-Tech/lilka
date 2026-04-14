export type {
  LilkaPackage,
  PackageAgency,
  PackageAgent,
  PackageCommand,
  PackageModelRef,
  PackageSkill,
  PackageSkillFile,
  PackageStep,
  PackageToolRef,
} from '@/server/shared/domain/schemas/package-schemas';

export interface PackageValidationResult {
  valid: boolean;
  compatible: boolean;
  errors: string[];
  warnings: string[];
}

export interface PackageImportResult {
  createdIds: Record<string, string[]>;
  warnings: string[];
}
