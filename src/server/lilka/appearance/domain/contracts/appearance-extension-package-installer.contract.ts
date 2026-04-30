import type { InstalledAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';

export interface InstallAppearanceExtensionPackageInput {
  sourcePath: string;
}

export interface InstallAppearanceExtensionPackageResult {
  extension: InstalledAppearanceExtension;
  warnings: string[];
}

export abstract class AppearanceExtensionPackageInstallerContract {
  abstract installLocalPackage(input: InstallAppearanceExtensionPackageInput): Promise<InstallAppearanceExtensionPackageResult>;
}
