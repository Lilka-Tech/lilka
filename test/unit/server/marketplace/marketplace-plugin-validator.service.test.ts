import { describe, expect, it } from 'bun:test';
import JSZip from 'jszip';
import type { MarketplacePluginMetadata } from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplacePluginValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-plugin-validator.service';

const metadata: MarketplacePluginMetadata = {
  artifactType: 'plugin',
  format: 'codex',
  nativeVersion: '1.0.0',
  reportVersion: 0,
  compatibilityReport: {},
  componentSummary: {},
  permissionSummary: {},
  redistributionAttested: true,
};

describe('MarketplacePluginValidatorService', () => {
  it('validates the native ZIP and versions its compatibility report', async () => {
    const zip = new JSZip();
    zip.file('.codex-plugin/plugin.json', JSON.stringify({ name: 'market-plugin', version: '1.0.0' }));
    zip.file('skills/example/SKILL.md', '# Example');
    const result = await new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), metadata);
    expect(result.reportVersion).toBe(1);
    expect(result.compatibilityReport.validated).toBe(true);
  });

  it('requires redistribution attestation before moderation', async () => {
    const zip = new JSZip();
    zip.file('.codex-plugin/plugin.json', JSON.stringify({ name: 'market-plugin', version: '1.0.0' }));
    await expect(
      new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), { ...metadata, redistributionAttested: false }),
    ).rejects.toThrow('rights');
  });

  it('rejects a manifest/version mismatch', async () => {
    const zip = new JSZip();
    zip.file('.codex-plugin/plugin.json', JSON.stringify({ name: 'market-plugin', version: '2.0.0' }));
    await expect(new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), metadata)).rejects.toThrow('does not match');
  });
});
