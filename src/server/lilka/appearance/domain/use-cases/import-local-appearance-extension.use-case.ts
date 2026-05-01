import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AppearanceExtensionPackageInstallerContract } from '../contracts/appearance-extension-package-installer.contract';
import type { ImportLocalAppearanceExtensionInputType, ImportLocalAppearanceExtensionResult } from '../dtos/appearance.dto';
import { UpsertInstalledAppearanceExtensionUseCase } from './upsert-installed-appearance-extension.use-case';

@Injectable()
export class ImportLocalAppearanceExtensionUseCase {
  constructor(
    private readonly packageInstaller: AppearanceExtensionPackageInstallerContract,
    private readonly upsertInstalledAppearanceExtensionUseCase: UpsertInstalledAppearanceExtensionUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: ImportLocalAppearanceExtensionInputType): Promise<ImportLocalAppearanceExtensionResult> {
    this.logger.info(`importLocalAppearanceExtensionUseCase input=${input.sourcePath}`);
    const result = await this.packageInstaller.installLocalPackage(input);
    const extension = await this.upsertInstalledAppearanceExtensionUseCase.execute(result.extension);
    this.logger.info(`importLocalAppearanceExtensionUseCase completed id=${extension.id}`);
    return {
      extension,
      warnings: result.warnings,
    };
  }
}
