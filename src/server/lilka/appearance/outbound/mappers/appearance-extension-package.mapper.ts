import { Injectable } from '@nestjs/common';
import type {
  ColorThemeManifest,
  IconThemeManifest,
  InstalledAppearanceExtension,
  ProductIconThemeManifest,
  VsCodeColorThemeDefinition,
} from '@/server/shared/schemas/appearance-schemas';
import type { VsCodeExtensionManifest } from '../types/vscode-extension-manifest.type';

@Injectable()
export class AppearanceExtensionPackageMapper {
  toInstalledExtension(
    manifest: VsCodeExtensionManifest,
    installedPath: string,
    iconDefinitionByPath: Map<string, IconThemeManifest['definition']>,
    colorDefinitionByPath: Map<string, VsCodeColorThemeDefinition | undefined> = new Map(),
  ): InstalledAppearanceExtension {
    const extensionId = this.buildExtensionId(manifest);
    return {
      id: extensionId,
      publisher: manifest.publisher,
      name: manifest.name,
      version: manifest.version,
      displayName: manifest.displayName,
      source: 'vsix',
      iconThemes: this.toIconThemes(manifest, extensionId, iconDefinitionByPath),
      colorThemes: this.toColorThemes(manifest, extensionId, colorDefinitionByPath),
      productIconThemes: this.toProductIconThemes(manifest, extensionId),
      installedPath,
      enabled: true,
    };
  }

  private toIconThemes(
    manifest: VsCodeExtensionManifest,
    extensionId: string,
    definitionByPath: Map<string, IconThemeManifest['definition']>,
  ): IconThemeManifest[] {
    return (manifest.contributes?.iconThemes ?? []).map((theme) => ({
      id: this.scopedId(extensionId, theme.id),
      label: theme.label,
      path: theme.path,
      sourceExtensionId: extensionId,
      capabilities: {
        fileIcons: true,
        folderIcons: true,
        svg: true,
        font: Boolean(definitionByPath.get(theme.path)?.fonts.length),
      },
      definition: definitionByPath.get(theme.path),
    }));
  }

  private toColorThemes(
    manifest: VsCodeExtensionManifest,
    extensionId: string,
    definitionByPath: Map<string, VsCodeColorThemeDefinition | undefined>,
  ): ColorThemeManifest[] {
    return (manifest.contributes?.themes ?? []).map((theme) => ({
      id: this.scopedId(extensionId, theme.id ?? theme.label),
      label: theme.label,
      path: theme.path,
      sourceExtensionId: extensionId,
      uiTheme: theme.uiTheme === 'vs' ? 'vs-light' : theme.uiTheme,
      definition: definitionByPath.get(theme.path),
    }));
  }

  private toProductIconThemes(manifest: VsCodeExtensionManifest, extensionId: string): ProductIconThemeManifest[] {
    return (manifest.contributes?.productIconThemes ?? []).map((theme) => ({
      id: this.scopedId(extensionId, theme.id),
      label: theme.label,
      path: theme.path,
      sourceExtensionId: extensionId,
    }));
  }

  private buildExtensionId(manifest: VsCodeExtensionManifest): string {
    return this.scopedId(manifest.publisher ?? 'unknown', manifest.name);
  }

  private scopedId(prefix: string, value: string): string {
    return `${this.slug(prefix)}.${this.slug(value)}`;
  }

  private slug(value: string): string {
    return value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
}
