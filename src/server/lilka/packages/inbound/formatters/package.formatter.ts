import { Injectable } from '@nestjs/common';
import type { LilkaPackage } from '../../domain/dtos/package.dto';

export interface ImportResult {
  createdIds: Record<string, string[]>;
  warnings: string[];
}

export interface ValidateResult {
  valid: boolean;
  compatible: boolean;
  errors: string[];
  warnings: string[];
}

@Injectable()
export class PackageFormatter {
  toPackageExportResponse(pkg: LilkaPackage) {
    return pkg;
  }

  toPackageImportResponse(result: ImportResult) {
    return {
      createdIds: result.createdIds,
      warnings: result.warnings,
    };
  }

  toPackageValidateResponse(result: ValidateResult) {
    return {
      valid: result.valid,
      compatible: result.compatible,
      errors: result.errors,
      warnings: result.warnings,
    };
  }
}
