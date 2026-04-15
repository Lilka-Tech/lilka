import { z } from 'zod';
import { LilkaPackageSchema } from '../../domain/dtos/package.dto';

export class PackageResponseDto {
  static QueryExportResponse = LilkaPackageSchema;

  static MutationImportPackageResponse = z.object({
    createdIds: z.record(z.string(), z.array(z.string())),
    warnings: z.array(z.string()),
  });

  static MutationValidatePackageResponse = z.object({
    valid: z.boolean(),
    compatible: z.boolean(),
    errors: z.array(z.string()),
    warnings: z.array(z.string()),
  });
}
