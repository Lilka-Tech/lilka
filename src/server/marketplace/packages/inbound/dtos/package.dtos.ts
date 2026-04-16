import { z } from 'zod';
import { LilkaPackageSchema } from '@/server/shared/domain/schemas/package-schemas';

export type { LilkaPackage } from '@/server/shared/domain/schemas/package-schemas';

export const QueryExportInput = z.string();
export const QueryExportOutput = z.record(z.string(), z.any());

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationImportPackageOutput = z.object({
  success: z.boolean(),
  message: z.string().optional(),
});

export const MutationValidatePackageInput = LilkaPackageSchema;
export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()).optional(),
});
