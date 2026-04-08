export {
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageModelRefSchema,
  PackageToolRefSchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageStepSchema,
  PackageAgencySchema,
  LilkaPackageSchema,
} from '@/server/shared/schemas';

export type {
  PackageSkillFile,
  PackageSkill,
  PackageAgent,
  PackageAgency,
  PackageStep,
  PackageCommand,
  PackageModelRef,
  PackageToolRef,
  LilkaPackage,
} from '@/server/shared/schemas';

import { z } from 'zod';
import { LilkaPackageSchema } from '@/server/shared/schemas';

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
