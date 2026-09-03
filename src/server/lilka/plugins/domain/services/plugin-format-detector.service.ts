import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import type { NativePluginFormat } from '../plugin.types';

export type MarketplacePluginEntry = {
  name: string;
  description: string;
  sourcePath: string;
};

export type DetectedPluginTarget =
  | { kind: 'plugin'; format: NativePluginFormat; root: string }
  | { kind: 'marketplace'; format: NativePluginFormat; root: string; marketplacePath: string; plugins: MarketplacePluginEntry[] };

const MARKETPLACE_PATHS: Array<[NativePluginFormat, string]> = [
  ['claude', '.claude-plugin/marketplace.json'],
  ['codex', '.agents/plugins/marketplace.json'],
];

const PLUGIN_MANIFEST_PATHS: Array<[NativePluginFormat, string]> = [
  ['codex', '.codex-plugin/plugin.json'],
  ['claude', '.claude-plugin/plugin.json'],
];

@Injectable()
export class PluginFormatDetectorService {
  async detect(root: string, requestedFormat?: NativePluginFormat): Promise<DetectedPluginTarget> {
    const absoluteRoot = path.resolve(root);
    const marketplace = await this.detectMarketplace(absoluteRoot);
    if (marketplace) {
      if (requestedFormat && marketplace.format !== requestedFormat) throw new Error(`Selected ${requestedFormat} marketplace was not found`);
      return marketplace;
    }
    const plugin = await this.detectPlugin(absoluteRoot, requestedFormat);
    if (plugin) return plugin;
    throw new Error('No Codex or Claude plugin or marketplace manifest was found');
  }

  async detectPluginAt(root: string, requestedFormat?: NativePluginFormat): Promise<Extract<DetectedPluginTarget, { kind: 'plugin' }>> {
    const plugin = await this.detectPlugin(path.resolve(root), requestedFormat);
    if (!plugin) throw new Error('No plugin manifest was found at the requested path');
    return plugin;
  }

  private async detectMarketplace(root: string): Promise<Extract<DetectedPluginTarget, { kind: 'marketplace' }> | null> {
    for (const [format, relative] of MARKETPLACE_PATHS) {
      const marketplacePath = path.join(root, relative);
      if (!(await this.isFile(marketplacePath))) continue;
      const raw = JSON.parse(await fs.readFile(marketplacePath, 'utf8')) as Record<string, unknown>;
      const plugins = this.parseMarketplacePlugins(root, raw.plugins);
      if (plugins.length === 0) throw new Error('Marketplace manifest contains no plugins');
      return { kind: 'marketplace', format, root, marketplacePath: relative, plugins };
    }
    return null;
  }

  private async detectPlugin(root: string, requestedFormat?: NativePluginFormat): Promise<Extract<DetectedPluginTarget, { kind: 'plugin' }> | null> {
    const available: Array<[NativePluginFormat, string]> = [];
    for (const [format, relative] of PLUGIN_MANIFEST_PATHS) {
      if (await this.isFile(path.join(root, relative))) available.push([format, relative]);
    }
    if (available.length === 0) return null;
    if (!requestedFormat && available.length > 1) throw new Error('Both Codex and Claude manifests exist; select a format explicitly');
    const format = requestedFormat ?? available[0][0];
    if (!available.some(([candidate]) => candidate === format)) throw new Error(`Selected ${format} manifest was not found`);
    return { kind: 'plugin', format, root };
  }

  private parseMarketplacePlugins(root: string, value: unknown): MarketplacePluginEntry[] {
    if (!Array.isArray(value)) return [];
    const output: MarketplacePluginEntry[] = [];
    for (const item of value) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const name = typeof record.name === 'string' ? record.name.trim() : '';
      if (!name) continue;
      const sourcePath = this.resolveMarketplaceSourcePath(root, record.source);
      if (!sourcePath) continue;
      output.push({
        name,
        description: typeof record.description === 'string' ? record.description : '',
        sourcePath,
      });
    }
    return output;
  }

  private resolveMarketplaceSourcePath(root: string, source: unknown): string | null {
    if (typeof source === 'string') {
      const relative = source.replace(/^\.\//, '');
      return this.assertContained(root, relative);
    }
    if (!source || typeof source !== 'object') return null;
    const record = source as Record<string, unknown>;
    if (record.source === 'local' && typeof record.path === 'string') {
      const relative = record.path.replace(/^\.\//, '');
      return this.assertContained(root, relative);
    }
    if (typeof record.path === 'string') {
      const relative = record.path.replace(/^\.\//, '');
      return this.assertContained(root, relative);
    }
    return null;
  }

  private assertContained(root: string, relative: string): string | null {
    const normalized = relative.replace(/^\.\//, '').replaceAll('\\', '/');
    const safeRelative = normalized.length === 0 || normalized === '.' ? '.' : normalized;
    if (path.isAbsolute(safeRelative)) return null;
    const resolved = path.resolve(root, safeRelative);
    const rootResolved = path.resolve(root);
    if (resolved !== rootResolved && !resolved.startsWith(`${rootResolved}${path.sep}`)) return null;
    return safeRelative;
  }

  private async isFile(value: string) {
    try {
      return (await fs.stat(value)).isFile();
    } catch {
      return false;
    }
  }
}
