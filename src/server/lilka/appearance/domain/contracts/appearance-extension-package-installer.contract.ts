import type { InstallAppearanceExtensionPackageInput, InstallAppearanceExtensionPackageResult } from '../dtos/appearance.dto';

export abstract class AppearanceExtensionPackageInstallerContract {
  abstract installLocalPackage(input: InstallAppearanceExtensionPackageInput): Promise<InstallAppearanceExtensionPackageResult>;
}
