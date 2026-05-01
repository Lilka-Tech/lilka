import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { VsCodeColorThemeDefinitionSchema, type VsCodeIconThemeDefinition, VsCodeIconThemeDefinitionSchema } from '@/server/shared/schemas/appearance-schemas';
import { AppearanceExtensionPackageInstallerContract } from '../../domain/contracts/appearance-extension-package-installer.contract';
import type { InstallAppearanceExtensionPackageInput } from '../../domain/dtos/appearance.dto';
import { AppearanceExtensionPackageMapper } from '../mappers/appearance-extension-package.mapper';
import { VsCodeExtensionManifestSchema, type VsCodeThemeContribution } from '../types/vscode-extension-manifest.type';

const execFileAsync = promisify(execFile);
export const APPEARANCE_EXTENSIONS_ROOT = path.join(homedir(), '.lilka', 'appearance', 'extensions');
const BLOCKED_MANIFEST_FIELDS = ['browser', 'module', 'exports', 'bin', 'extensionDependencies', 'extensionPack'];
const ALLOWED_EXTENSIONS = new Set(['.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ttf', '.otf', '.woff', '.woff2']);
const MAX_VSIX_BYTES = 25 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 2048;

@Injectable()
export class AppearanceExtensionFilesystemAdapter implements AppearanceExtensionPackageInstallerContract {
  private static readonly SVG_UNSAFE_PATTERN = /<script\b|[\s<]on[a-z]+\s*=|<foreignObject\b|url\s*\(\s*["']?(?:https?:|file:|data:|\/\/)/i;
  private static readonly SVG_HREF_PATTERN = /(?:xlink:)?href\s*=\s*["']([^"']+)["']/gi;
  private static readonly SVG_SAFE_DATA_IMAGE_PATTERN = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i;
  private static readonly SVG_SAFE_DATA_IMAGE_VALUE_PATTERN = /data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+/gi;

  constructor(
    private readonly logger: PinoLogger,
    private readonly mapper: AppearanceExtensionPackageMapper,
  ) {}

  async installLocalPackage(input: InstallAppearanceExtensionPackageInput) {
    this.logger.info({ sourcePath: input.sourcePath }, 'Installing local appearance extension package');
    const packageRoot = await this.preparePackageRoot(input);
    try {
      const manifest = await this.readManifest(packageRoot.rootPath);
      const referencedFiles = new Set<string>(['package.json']);
      const parsed = await this.readContributionFiles(packageRoot.rootPath, manifest, referencedFiles);
      const installId = this.mapper.toInstalledExtension(manifest, '', parsed.iconDefinitions, parsed.colorDefinitions).id;
      const installPath = path.join(APPEARANCE_EXTENSIONS_ROOT, installId);
      await mkdir(APPEARANCE_EXTENSIONS_ROOT, { recursive: true });
      await rm(installPath, { force: true, recursive: true });
      await this.copyReferencedFiles(packageRoot.rootPath, installPath, referencedFiles);
      await writeFile(path.join(installPath, 'package.json'), JSON.stringify(manifest, null, 2));
      return {
        extension: this.mapper.toInstalledExtension(manifest, installPath, parsed.iconDefinitions, parsed.colorDefinitions),
        warnings: [],
      };
    } finally {
      if (packageRoot.cleanupPath) await rm(packageRoot.cleanupPath, { force: true, recursive: true });
    }
  }

  private async preparePackageRoot(input: InstallAppearanceExtensionPackageInput): Promise<{ rootPath: string; cleanupPath?: string }> {
    if (this.isRemoteUrl(input.sourcePath)) {
      if (input.source !== 'remote') throw new BadRequestException('Remote VSIX import is only available through trusted marketplace sources');
      return this.prepareRemotePackage(input.sourcePath);
    }

    const resolvedSource = path.resolve(input.sourcePath);
    const sourceStat = await stat(resolvedSource);
    if (sourceStat.isDirectory()) {
      if (await this.exists(path.join(resolvedSource, 'package.json'))) return { rootPath: resolvedSource };
      if (await this.exists(path.join(resolvedSource, 'extension', 'package.json'))) return { rootPath: path.join(resolvedSource, 'extension') };
      throw new BadRequestException('VSIX rejected: package.json was not found');
    }
    if (!sourceStat.isFile()) throw new BadRequestException('Appearance extension package must be a VSIX file or local directory');
    if (sourceStat.size > MAX_VSIX_BYTES) throw new BadRequestException('VSIX rejected: package archive is too large');
    return this.prepareArchivePackage(resolvedSource);
  }

  private async prepareRemotePackage(sourceUrl: string): Promise<{ rootPath: string; cleanupPath?: string }> {
    const url = this.parseRemoteUrl(sourceUrl);
    const tempPath = await mkdtemp(path.join(tmpdir(), 'lilka-appearance-extension-'));
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/octet-stream' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new BadRequestException(`VSIX rejected: remote package download failed: ${response.status}`);
      const contentLength = Number(response.headers.get('content-length') ?? 0);
      if (contentLength > MAX_VSIX_BYTES) throw new BadRequestException('VSIX rejected: package archive is too large');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > MAX_VSIX_BYTES) throw new BadRequestException('VSIX rejected: package archive is too large');
      const archivePath = path.join(tempPath, 'extension.vsix');
      await writeFile(archivePath, buffer);
      return await this.prepareArchivePackage(archivePath, tempPath);
    } catch (error) {
      await rm(tempPath, { force: true, recursive: true });
      throw error;
    }
  }

  private async prepareArchivePackage(archivePath: string, cleanupPath?: string): Promise<{ rootPath: string; cleanupPath?: string }> {
    this.validateArchiveEntries(await this.listArchiveEntries(archivePath));
    const tempPath = cleanupPath ?? (await mkdtemp(path.join(tmpdir(), 'lilka-appearance-extension-')));
    await execFileAsync('unzip', ['-q', archivePath, '-d', tempPath], { maxBuffer: 1024 * 1024 });
    if (await this.exists(path.join(tempPath, 'package.json'))) return { rootPath: tempPath, cleanupPath: tempPath };
    if (await this.exists(path.join(tempPath, 'extension', 'package.json'))) return { rootPath: path.join(tempPath, 'extension'), cleanupPath: tempPath };
    throw new BadRequestException('VSIX rejected: package.json was not found');
  }

  private async listArchiveEntries(archivePath: string): Promise<string[]> {
    try {
      const { stdout } = await execFileAsync('unzip', ['-Z1', archivePath], { maxBuffer: 1024 * 1024 });
      return stdout
        .split('\n')
        .map((entry) => entry.trim())
        .filter(Boolean);
    } catch {
      throw new BadRequestException('VSIX rejected: archive could not be read');
    }
  }

  private validateArchiveEntries(entries: string[]): void {
    if (entries.length === 0) throw new BadRequestException('VSIX rejected: archive is empty');
    if (entries.length > MAX_ARCHIVE_ENTRIES) throw new BadRequestException('VSIX rejected: archive has too many files');
    const seen = new Set<string>();
    for (const entry of entries) {
      const normalized = this.normalizePackagePath(entry);
      if (seen.has(normalized)) throw new BadRequestException(`VSIX rejected: duplicate package path ${entry}`);
      seen.add(normalized);
    }
  }

  private async readManifest(packageRoot: string) {
    const rawObject = this.parseJsonObject(await this.readJsonFile(packageRoot, 'package.json'), 'package.json');
    for (const field of BLOCKED_MANIFEST_FIELDS) {
      if (field in rawObject) throw new BadRequestException(`VSIX rejected: package.json contains ${field}`);
    }
    const parsed = VsCodeExtensionManifestSchema.safeParse(rawObject);
    if (!parsed.success) throw new BadRequestException('VSIX rejected: package.json manifest is invalid');
    if (!parsed.data.contributes?.themes?.length && !parsed.data.contributes?.iconThemes?.length && !parsed.data.contributes?.productIconThemes?.length) {
      throw new BadRequestException('VSIX rejected: no supported visual contributions found');
    }
    return parsed.data;
  }

  private async readContributionFiles(
    packageRoot: string,
    manifest: Awaited<ReturnType<AppearanceExtensionFilesystemAdapter['readManifest']>>,
    referencedFiles: Set<string>,
  ) {
    const iconDefinitions = new Map();
    const colorDefinitions = new Map();
    for (const theme of manifest.contributes?.themes ?? []) {
      const raw = await this.assertContributionJson(packageRoot, theme, referencedFiles, 'color theme');
      const parsed = VsCodeColorThemeDefinitionSchema.safeParse(this.parseJsonObject(raw, theme.path));
      if (!parsed.success) throw new BadRequestException(`VSIX rejected: color theme definition is invalid: ${theme.path}`);
      colorDefinitions.set(theme.path, parsed.data);
    }
    for (const theme of manifest.contributes?.productIconThemes ?? [])
      await this.assertContributionJson(packageRoot, theme, referencedFiles, 'product icon theme');
    for (const theme of manifest.contributes?.iconThemes ?? []) {
      const raw = await this.assertContributionJson(packageRoot, theme, referencedFiles, 'icon theme');
      const parsed = VsCodeIconThemeDefinitionSchema.safeParse(this.parseJsonObject(raw, theme.path));
      if (!parsed.success) throw new BadRequestException(`VSIX rejected: icon theme definition is invalid: ${theme.path}`);
      await this.assertIconThemeAssets(packageRoot, theme.path, parsed.data, referencedFiles);
      iconDefinitions.set(theme.path, parsed.data);
    }
    return { iconDefinitions, colorDefinitions };
  }

  private async assertContributionJson(
    packageRoot: string,
    contribution: VsCodeThemeContribution,
    referencedFiles: Set<string>,
    label: string,
  ): Promise<string> {
    const normalized = this.normalizePackagePath(contribution.path);
    if (path.posix.extname(normalized).toLowerCase() !== '.json')
      throw new BadRequestException(`VSIX rejected: ${label} path must be JSON: ${contribution.path}`);
    referencedFiles.add(normalized);
    return this.readJsonFile(packageRoot, normalized);
  }

  private async assertIconThemeAssets(
    packageRoot: string,
    themePath: string,
    definition: VsCodeIconThemeDefinition,
    referencedFiles: Set<string>,
  ): Promise<void> {
    const baseDir = path.posix.dirname(this.normalizePackagePath(themePath));
    for (const icon of Object.values(definition.iconDefinitions)) {
      if (!icon.iconPath) continue;
      const assetPath = this.normalizePackagePath(baseDir === '.' ? icon.iconPath : path.posix.join(baseDir, this.normalizePackagePath(icon.iconPath)));
      await this.assertStaticAsset(packageRoot, assetPath);
      referencedFiles.add(assetPath);
    }
    for (const font of definition.fonts) {
      for (const source of font.src) {
        const assetPath = this.normalizePackagePath(baseDir === '.' ? source.path : path.posix.join(baseDir, this.normalizePackagePath(source.path)));
        await this.assertStaticAsset(packageRoot, assetPath);
        referencedFiles.add(assetPath);
      }
    }
  }

  private async assertStaticAsset(packageRoot: string, relativePath: string): Promise<void> {
    if (!this.isAllowedStaticFile(relativePath)) throw new BadRequestException(`VSIX rejected: unsupported asset ${relativePath}`);
    const fullPath = this.resolveInsidePackage(packageRoot, relativePath);
    const fileStat = await stat(fullPath).catch(() => null);
    if (!fileStat?.isFile()) throw new BadRequestException(`VSIX rejected: referenced asset is missing: ${relativePath}`);
    if (fileStat.size > 5 * 1024 * 1024) throw new BadRequestException(`VSIX rejected: referenced asset is too large: ${relativePath}`);
    if (path.posix.extname(relativePath).toLowerCase() === '.svg') await this.assertSafeSvg(fullPath, relativePath);
  }

  private async assertSafeSvg(fullPath: string, relativePath: string): Promise<void> {
    const raw = await readFile(fullPath, 'utf8');
    for (const match of raw.matchAll(AppearanceExtensionFilesystemAdapter.SVG_HREF_PATTERN)) {
      const href = match[1].trim();
      if (href.startsWith('#') || AppearanceExtensionFilesystemAdapter.SVG_SAFE_DATA_IMAGE_PATTERN.test(href)) continue;
      throw new BadRequestException(`VSIX rejected: SVG contains unsafe content: ${relativePath}`);
    }
    const rawWithoutSafeDataImages = raw.replace(AppearanceExtensionFilesystemAdapter.SVG_SAFE_DATA_IMAGE_VALUE_PATTERN, 'data:image/png;base64,');
    if (AppearanceExtensionFilesystemAdapter.SVG_UNSAFE_PATTERN.test(rawWithoutSafeDataImages)) {
      throw new BadRequestException(`VSIX rejected: SVG contains unsafe content: ${relativePath}`);
    }
  }

  private async readJsonFile(packageRoot: string, relativePath: string): Promise<string> {
    const fullPath = this.resolveInsidePackage(packageRoot, relativePath);
    const fileStat = await stat(fullPath).catch(() => null);
    if (!fileStat?.isFile()) throw new BadRequestException(`VSIX rejected: referenced JSON is missing: ${relativePath}`);
    if (fileStat.size > 1024 * 1024) throw new BadRequestException(`VSIX rejected: JSON file is too large: ${relativePath}`);
    return readFile(fullPath, 'utf8');
  }

  private parseJsonObject(raw: string, label: string): Record<string, unknown> {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid root');
      return parsed;
    } catch {
      throw new BadRequestException(`VSIX rejected: invalid JSON in ${label}`);
    }
  }

  private async copyReferencedFiles(sourceRoot: string, installPath: string, referencedFiles: Set<string>): Promise<void> {
    await mkdir(installPath, { recursive: true });
    for (const relativePath of referencedFiles) {
      const sourcePath = this.resolveInsidePackage(sourceRoot, relativePath);
      const destinationPath = this.resolveInsidePackage(installPath, relativePath);
      await mkdir(path.dirname(destinationPath), { recursive: true });
      await copyFile(sourcePath, destinationPath);
    }
  }

  private resolveInsidePackage(packageRoot: string, relativePath: string): string {
    const normalized = this.normalizePackagePath(relativePath);
    const resolved = path.resolve(packageRoot, normalized);
    const relative = path.relative(packageRoot, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new BadRequestException(`VSIX rejected: package path escapes extension: ${relativePath}`);
    return resolved;
  }

  private normalizePackagePath(value: string): string {
    const trimmed = value.trim();
    if (!trimmed || trimmed.includes('\\') || this.hasControlCharacter(trimmed)) throw new BadRequestException(`VSIX rejected: unsafe package path ${value}`);
    if (trimmed.startsWith('/') || trimmed.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(trimmed))
      throw new BadRequestException(`VSIX rejected: unsafe package path ${value}`);
    const normalized = path.posix.normalize(trimmed);
    const segments = normalized.split('/').filter(Boolean);
    if (normalized === '.' || normalized.startsWith('../') || normalized === '..' || segments.some((segment) => segment === '.' || segment === '..')) {
      throw new BadRequestException(`VSIX rejected: package path escapes extension: ${value}`);
    }
    return normalized;
  }

  private isAllowedStaticFile(relativePath: string): boolean {
    return ALLOWED_EXTENSIONS.has(path.posix.extname(relativePath).toLowerCase());
  }

  private hasControlCharacter(value: string): boolean {
    return [...value].some((char) => char.charCodeAt(0) <= 31);
  }

  private isRemoteUrl(value: string): boolean {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' || url.protocol === 'http:';
    } catch {
      return false;
    }
  }

  private parseRemoteUrl(value: string): string {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') throw new Error('Only HTTPS is allowed');
      return url.toString();
    } catch {
      throw new BadRequestException('VSIX rejected: remote package URL is invalid');
    }
  }

  private async exists(filePath: string): Promise<boolean> {
    try {
      await stat(filePath);
      return true;
    } catch {
      return false;
    }
  }
}
