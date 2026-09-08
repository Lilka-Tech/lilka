import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import type { NativePluginFormat, NativePluginInspection, PluginScope } from '../plugin.types';
import { ExternalPluginSourceService } from './external-plugin-source.service';
import { type MarketplacePluginEntry, PluginFormatDetectorService } from './plugin-format-detector.service';

export type GitPluginInspectionResult = NativePluginInspection & {
  repository: string;
  resolvedRef: string;
  pluginPath?: string;
  marketplace?: {
    format: NativePluginFormat;
    plugins: MarketplacePluginEntry[];
  };
};

@Injectable()
export class GitPluginImportService {
  constructor(
    private readonly source: ExternalPluginSourceService,
    private readonly detector: PluginFormatDetectorService,
    private readonly plugins: NativePluginService,
  ) {}

  async inspectFromGit(input: { repo: string; format?: NativePluginFormat; pluginName?: string }) {
    const checkout = await this.source.checkout(input.repo);
    try {
      const detected = await this.detector.detect(checkout.root, input.format);
      if (detected.kind === 'marketplace') {
        const plugin = this.pickMarketplacePlugin(detected.plugins, input.pluginName);
        const pluginRoot = await this.detector.detectPluginAt(this.resolvePluginRoot(checkout.root, plugin.sourcePath), input.format);
        const inspection = await this.plugins.inspect(pluginRoot.root, pluginRoot.format);
        return this.toResult(checkout, inspection, plugin.sourcePath, {
          format: detected.format,
          plugins: detected.plugins,
        });
      }
      const inspection = await this.plugins.inspect(detected.root, detected.format);
      return this.toResult(checkout, inspection);
    } finally {
      await checkout.cleanup();
    }
  }

  async importFromGit(input: { repo: string; format?: NativePluginFormat; pluginName?: string; scope: PluginScope; projectId?: string | null }) {
    const checkout = await this.source.checkout(input.repo);
    try {
      const detected = await this.detector.detect(checkout.root, input.format);
      let pluginRoot = detected.root;
      let format = detected.format;
      let provenance = `git:${checkout.repository}@${checkout.resolvedRef}`;
      if (detected.kind === 'marketplace') {
        const plugin = this.pickMarketplacePlugin(detected.plugins, input.pluginName);
        const resolved = await this.detector.detectPluginAt(this.resolvePluginRoot(checkout.root, plugin.sourcePath), input.format);
        pluginRoot = resolved.root;
        format = resolved.format;
        provenance = `git:${checkout.repository}@${checkout.resolvedRef}#${plugin.name}`;
      }
      return await this.plugins.import(pluginRoot, input.scope, input.projectId, format, provenance);
    } finally {
      await checkout.cleanup();
    }
  }

  private pickMarketplacePlugin(plugins: MarketplacePluginEntry[], pluginName?: string): MarketplacePluginEntry {
    if (pluginName) {
      const selected = plugins.find((plugin) => plugin.name === pluginName);
      if (!selected) throw new Error(`Plugin "${pluginName}" was not found in marketplace manifest`);
      return selected;
    }
    if (plugins.length === 1) return plugins[0];
    throw new Error('Marketplace contains multiple plugins; select pluginName explicitly');
  }

  private resolvePluginRoot(marketplaceRoot: string, sourcePath: string): string {
    return path.resolve(marketplaceRoot, sourcePath);
  }

  private toResult(
    checkout: { repository: string; resolvedRef: string },
    inspection: NativePluginInspection,
    pluginPath?: string,
    marketplace?: GitPluginInspectionResult['marketplace'],
  ): GitPluginInspectionResult {
    return {
      ...inspection,
      repository: checkout.repository,
      resolvedRef: checkout.resolvedRef,
      pluginPath,
      marketplace,
    };
  }
}
