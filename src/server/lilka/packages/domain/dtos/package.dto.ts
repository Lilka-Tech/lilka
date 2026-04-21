import { z } from 'zod';
import {
  LilkaPackageSchema,
  PackageAgencySchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageModelRefSchema,
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageStepSchema,
  PackageToolRefSchema,
  SEMVER_PATTERN,
} from '@/server/shared/domain/schemas/package-schemas';

/**
 * Package DTO facade — everything lives in
 * `@/server/shared/domain/schemas/package-schemas` so the manifest stays
 * the single source of truth. This file only re-exports and adds the
 * router-level input/output aliases.
 */
export {
  LilkaPackageSchema,
  PackageAgencySchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageModelRefSchema,
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageStepSchema,
  PackageToolRefSchema,
  SEMVER_PATTERN,
};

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

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationValidatePackageInput = LilkaPackageSchema;

/**
 * Export input accepts either a bare id (legacy) OR a struct carrying the
 * semver that should stamp the resulting package.
 */
export const QueryExportInput = z.union([
  z.string(),
  z.object({ id: z.string(), semver: z.string().optional() }),
]);

export const MutationImportPackageOutput = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});

export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const QueryExportOutput = LilkaPackageSchema;
