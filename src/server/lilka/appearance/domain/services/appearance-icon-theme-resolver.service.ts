import { Injectable } from '@nestjs/common';
import type {
  IconThemeManifest,
  ResolvedIcon,
  ResolveIconInput,
  VsCodeIconDefinition,
  VsCodeIconThemeDefinition,
} from '@/server/shared/schemas/appearance-schemas';

@Injectable()
export class AppearanceIconThemeResolverService {
  resolve(input: ResolveIconInput, theme: IconThemeManifest | null): ResolvedIcon {
    const definition = theme?.definition;
    if (!definition) return this.fallback(input.kind);

    const definitionId = input.kind === 'folder' ? this.resolveFolderDefinitionId(input, definition) : this.resolveFileDefinitionId(input, definition);
    if (!definitionId) return this.fallback(input.kind);

    const iconDefinition = definition.iconDefinitions[definitionId];
    if (!iconDefinition) return this.fallback(input.kind, definitionId);

    return this.resolveDefinition(iconDefinition, theme?.path, definitionId, input.kind);
  }

  private resolveFolderDefinitionId(input: ResolveIconInput, definition: VsCodeIconThemeDefinition): string | null {
    const candidates = this.nameCandidates(input);
    if (input.expanded) {
      const expandedMatch = this.findByCandidates(definition.folderNamesExpanded, candidates);
      if (expandedMatch) return expandedMatch;
      if (definition.folderExpanded) return definition.folderExpanded;
    }

    return this.findByCandidates(definition.folderNames, candidates) ?? definition.folder ?? definition.folderExpanded ?? null;
  }

  private resolveFileDefinitionId(input: ResolveIconInput, definition: VsCodeIconThemeDefinition): string | null {
    const candidates = this.nameCandidates(input);
    const fileNameMatch = this.findByCandidates(definition.fileNames, candidates);
    if (fileNameMatch) return fileNameMatch;

    const extensionMatch = this.findByCandidates(definition.fileExtensions, this.extensionCandidates(input));
    if (extensionMatch) return extensionMatch;

    if (input.languageId) {
      const languageMatch = definition.languageIds[input.languageId.toLowerCase()] ?? definition.languageIds[input.languageId];
      if (languageMatch) return languageMatch;
    }

    return definition.file ?? null;
  }

  private resolveDefinition(
    definition: VsCodeIconDefinition,
    basePath: string | undefined,
    label: string,
    fallbackKind: ResolveIconInput['kind'],
  ): ResolvedIcon {
    if (definition.iconPath) {
      const src = this.safeAssetPath(definition.iconPath, basePath);
      if (src) return { type: this.iconAssetType(src), src, label };
    }

    if (definition.fontCharacter) {
      return {
        type: 'font',
        fontFamily: definition.fontId,
        character: definition.fontCharacter,
        label,
      };
    }

    return this.fallback(fallbackKind, label);
  }

  private findByCandidates(map: Record<string, string>, candidates: string[]): string | null {
    const normalizedMap = new Map(Object.entries(map).map(([key, value]) => [key.toLowerCase().replace(/^\./, ''), value]));
    for (const candidate of candidates) {
      const match = normalizedMap.get(candidate.toLowerCase().replace(/^\./, ''));
      if (match) return match;
    }
    return null;
  }

  private nameCandidates(input: ResolveIconInput): string[] {
    const name = input.name.toLowerCase();
    return [...new Set([...this.pathSuffixCandidates(input.path, name), name])];
  }

  private extensionCandidates(input: ResolveIconInput): string[] {
    const explicit = input.extension ? input.extension.toLowerCase().replace(/^\./, '') : null;
    const nameParts = input.name.toLowerCase().split('.').filter(Boolean);
    const extensions = nameParts.length > 1 ? nameParts.slice(1).map((_, index) => nameParts.slice(index + 1).join('.')) : [];
    const parentCandidates = this.parentPathSuffixCandidates(input.path, input.name);
    const values = [...extensions, ...(explicit ? [explicit] : [])];
    const deduped = [...new Set(values)];
    return parentCandidates.length > 0 ? deduped.flatMap((extension) => [...parentCandidates.map((parent) => `${parent}/${extension}`), extension]) : deduped;
  }

  private pathSuffixCandidates(inputPath: string | undefined, name: string): string[] {
    const normalizedPath = this.normalizeLookupPath(inputPath);
    if (!normalizedPath) return [];
    const segments = normalizedPath.split('/').filter(Boolean);
    const targetSegments = segments.at(-1) === name ? segments : [...segments, name];
    const candidates: string[] = [];
    for (let index = 0; index < targetSegments.length; index += 1) {
      candidates.push(targetSegments.slice(index).join('/'));
    }
    return candidates;
  }

  private parentPathSuffixCandidates(inputPath: string | undefined, name: string): string[] {
    const candidates = this.pathSuffixCandidates(inputPath, name.toLowerCase());
    return candidates
      .map((candidate) => {
        const segments = candidate.split('/').filter(Boolean);
        segments.pop();
        return segments.join('/');
      })
      .filter(Boolean);
  }

  private normalizeLookupPath(inputPath: string | undefined): string | null {
    if (!inputPath) return null;
    const normalized = inputPath
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/\/+/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
    return normalized || null;
  }

  private safeAssetPath(iconPath: string, basePath: string | undefined): string | null {
    if (this.isSafeImageDataUri(iconPath)) return iconPath;
    const normalizedIconPath = this.safeRelativePath(iconPath);
    if (!normalizedIconPath) return null;
    const normalizedBasePath = basePath ? this.assetBasePath(basePath) : null;
    return normalizedBasePath ? `${normalizedBasePath}/${normalizedIconPath}` : normalizedIconPath;
  }

  private assetBasePath(value: string): string | null {
    const normalized = this.safeRelativePath(value);
    if (!normalized) return null;
    if (!normalized.endsWith('.json')) return normalized;
    const segments = normalized.split('/');
    segments.pop();
    return segments.length > 0 ? segments.join('/') : null;
  }

  private safeRelativePath(value: string): string | null {
    const trimmed = value.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) return null;
    const segments = trimmed.split('/').filter(Boolean);
    if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) return null;
    return segments.join('/');
  }

  private isSafeImageDataUri(value: string): boolean {
    return /^data:image\/(?:svg\+xml|png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value.trim());
  }

  private iconAssetType(value: string): 'svg' | 'image' {
    const normalized = value.toLowerCase().split('?')[0];
    return normalized.startsWith('data:image/svg+xml') || normalized.endsWith('.svg') ? 'svg' : 'image';
  }

  private fallback(kind: ResolveIconInput['kind'], label?: string): ResolvedIcon {
    return { type: 'fallback', label: label ?? (kind === 'folder' ? 'Folder' : 'File') };
  }
}
