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
} from '@/server/shared/domain/schemas/package-schemas';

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
};

// Type aliases inferred locally so nestjs-trpc can resolve them without
// following transitive `export type` re-exports across modules.
export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;
export type PackageSkill = z.infer<typeof PackageSkillSchema>;
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;
export type PackageAgent = z.infer<typeof PackageAgentSchema>;
export type PackageCommand = z.infer<typeof PackageCommandSchema>;
export type PackageStep = z.infer<typeof PackageStepSchema>;
export type PackageAgency = z.infer<typeof PackageAgencySchema>;
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;
export type {
  PackageAgencyType,
  PackageStepType,
} from '@/server/shared/domain/schemas/package-schemas';

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationImportPackageOutput = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});

export const MutationValidatePackageInput = LilkaPackageSchema;
export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const QueryExportInput = z.string();
export const QueryExportOutput = LilkaPackageSchema;
