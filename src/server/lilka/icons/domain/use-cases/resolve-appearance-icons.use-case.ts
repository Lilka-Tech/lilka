import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AppearanceIconEntity } from '../entities/appearance-icon.entity';
import { QueryActiveAppearanceIconUseCase } from './query-active-appearance-icon.use-case';

@Injectable()
export class ResolveAppearanceIconsUseCase {
  private readonly dataUriPattern = /^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;

  constructor(
    private readonly queryActiveAppearanceIconUseCase: QueryActiveAppearanceIconUseCase,
    @InjectPinoLogger(ResolveAppearanceIconsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: {
    icons: Array<{ kind: 'file' | 'folder'; name: string; extension?: string; path?: string; expanded?: boolean; languageId?: string }>;
  }) {
    this.logger.info(`Resolving appearance icons count=${input.icons.length}`);

    const activeTheme = await this.queryActiveAppearanceIconUseCase.execute();
    const resolvedIcons = input.icons.map((item) => this.matchItemToIconAsset(item, activeTheme));

    this.logger.info(`Appearance icons resolved count=${resolvedIcons.length}`);
    return resolvedIcons;
  }

  private matchItemToIconAsset(
    item: { kind: 'file' | 'folder'; name: string; extension?: string; path?: string; expanded?: boolean; languageId?: string },
    theme: AppearanceIconEntity,
  ) {
    const assetKey = item.kind === 'folder' ? this.identifyFolderIconKey(item, theme.definition) : this.identifyFileIconKey(item, theme.definition);

    return this.createResolutionResult(assetKey ?? this.identifyFallbackIconKey(item.kind, item.expanded, theme.fallback), item.kind, theme.assets);
  }

  private createResolutionResult(assetKey: string | null, kind: 'file' | 'folder', assets: Record<string, string>) {
    if (!assetKey) {
      return this.buildFallbackResult(kind === 'folder' ? 'Folder' : 'File');
    }

    const iconSource = assets[assetKey] ?? this.getEmbeddedImageData(assetKey);

    if (!iconSource) {
      return this.buildFallbackResult(assetKey);
    }

    return { type: 'image' as const, src: iconSource, label: assetKey };
  }

  private buildFallbackResult(label: string) {
    return { type: 'fallback' as const, label };
  }

  private identifyFolderIconKey(item: { name: string; path?: string; expanded?: boolean }, definition: Record<string, unknown>): string | null {
    const lookupNames = this.generateFolderLookupNames(item);

    if (item.expanded) {
      return this.resolveExpandedFolderKey(lookupNames, definition);
    }

    return this.resolveStandardFolderKey(lookupNames, definition);
  }

  private resolveExpandedFolderKey(lookupNames: string[], definition: Record<string, unknown>): string | null {
    const specificMatch =
      this.findFirstMatch(this.ensureRecord(definition.folderNamesExpanded), lookupNames) ??
      this.findFirstMatch(this.ensureRecord(definition.folderIcons), lookupNames);
    return specificMatch ?? this.ensureValidString(definition.folderExpanded);
  }

  private resolveStandardFolderKey(lookupNames: string[], definition: Record<string, unknown>): string | null {
    return (
      this.findFirstMatch(this.ensureRecord(definition.folderIcons), lookupNames) ??
      this.findFirstMatch(this.ensureRecord(definition.folderNames), lookupNames) ??
      this.ensureValidString(definition.folder) ??
      this.ensureValidString(definition.folderExpanded)
    );
  }

  private identifyFileIconKey(
    item: { name: string; extension?: string; path?: string; languageId?: string },
    definition: Record<string, unknown>,
  ): string | null {
    return (
      this.findFileMatchByName(item, definition) ??
      this.findFileMatchByExtension(item, definition) ??
      this.findFileMatchByLanguage(item, definition) ??
      this.ensureValidString(definition.file)
    );
  }

  private findFileMatchByName(item: { name: string; path?: string }, definition: Record<string, unknown>) {
    const lookupNames = this.generateFolderLookupNames(item);
    return (
      this.findFirstMatch(this.ensureRecord(definition.fileIcons), lookupNames) ?? this.findFirstMatch(this.ensureRecord(definition.fileNames), lookupNames)
    );
  }

  private findFileMatchByExtension(item: { name: string; extension?: string }, definition: Record<string, unknown>) {
    const lookupNames = this.generateFileExtensionPossibilities(item);
    return (
      this.findFirstMatch(this.ensureRecord(definition.fileIcons), lookupNames) ??
      this.findFirstMatch(this.ensureRecord(definition.fileExtensions), lookupNames)
    );
  }

  private findFileMatchByLanguage(item: { languageId?: string }, definition: Record<string, unknown>) {
    if (!item.languageId) return null;
    const mapping = this.ensureRecord(definition.languageIds);
    return this.ensureValidString(mapping[item.languageId.toLowerCase()] ?? mapping[item.languageId]);
  }

  private findFirstMatch(themeMapping: Record<string, unknown>, searchCandidates: string[]): string | null {
    const normalizedTheme = this.getNormalizedThemeMap(themeMapping);

    for (const candidate of searchCandidates) {
      const match = normalizedTheme.get(this.sanitizeKeyForComparison(candidate));
      if (match) return match;
    }

    return null;
  }

  private getNormalizedThemeMap(themeMapping: Record<string, unknown>): Map<string, string | null> {
    return new Map(Object.entries(themeMapping).map(([key, value]) => [this.sanitizeKeyForComparison(key), this.ensureValidString(value)]));
  }

  private generateFolderLookupNames(item: { name: string; path?: string }): string[] {
    const name = item.name.toLowerCase();
    const pathBasedNames = this.generatePathHierarchyCandidates(item.path, name);
    return [...new Set([...pathBasedNames, name])];
  }

  private generateFileExtensionPossibilities(item: { name: string; extension?: string }): string[] {
    const explicitExtension = item.extension ? this.sanitizeKeyForComparison(item.extension) : null;
    const multiPartExtensions = this.extractCompoundExtensions(item.name);

    return [...new Set([...multiPartExtensions, ...(explicitExtension ? [explicitExtension] : [])])];
  }

  private extractCompoundExtensions(fileName: string): string[] {
    const parts = fileName.toLowerCase().split('.').filter(Boolean);
    if (parts.length <= 1) return [];
    return parts.slice(1).map((_, index) => parts.slice(index + 1).join('.'));
  }

  private generatePathHierarchyCandidates(inputPath: string | undefined, itemName: string): string[] {
    const path = this.standardizePathFormat(inputPath);
    if (!path) return [];

    const segments = path.split('/').filter(Boolean);
    const breadcrumbs = segments.at(-1) === itemName ? segments : [...segments, itemName];

    return breadcrumbs.map((_, index) => breadcrumbs.slice(index).join('/'));
  }

  private standardizePathFormat(inputPath: string | undefined): string | null {
    if (!inputPath) return null;
    return inputPath
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/\/+/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
  }

  private sanitizeKeyForComparison(key: string): string {
    return key.toLowerCase().replace(/^\./, '');
  }

  private identifyFallbackIconKey(kind: 'file' | 'folder', expanded: boolean | undefined, fallback: Record<string, unknown> | null): string | null {
    if (kind === 'file') return this.ensureValidString(fallback?.file);
    if (expanded) return this.ensureValidString(fallback?.folderOpen) ?? this.ensureValidString(fallback?.folder);
    return this.ensureValidString(fallback?.folder) ?? this.ensureValidString(fallback?.folderOpen);
  }

  private getEmbeddedImageData(value: string): string | null {
    return this.dataUriPattern.test(value.trim()) ? value : null;
  }

  private ensureRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  }

  private ensureValidString(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value : null;
  }
}
