import { describe, expect, it, mock, test } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { MarketplaceEconomicsService } from '@server/marketplace/marketplace/domain/services/marketplace-economics.service';
import JSZip from 'jszip';
import type { MarketplacePluginMetadata } from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplacePluginValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-plugin-validator.service';
import { MarketplaceToolValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-tool-validator.service';
import { assertMarketplaceZipSafe } from '@/server/marketplace/marketplace/domain/services/marketplace-zip-safety';
import { MarketplaceController } from '@/server/marketplace/marketplace/inbound/marketplace.controller';

describe('MarketplaceController ownership', () => {
  test('seller registration cannot override authenticated ownership or provider-managed state', async () => {
    const upsertSeller = mock(async (input: unknown) => input);
    const context = { require: async () => ({ tenantId: 'trusted-tenant', userId: 'trusted-user', role: 'owner' }) };
    const controller = new MarketplaceController({ upsertSeller } as never, {} as never, {} as never, context as never, {} as never);
    await controller.seller('Bearer fixture', 'trusted-tenant', {
      country: 'BR',
      termsVersion: 'v1',
      acceptTerms: true,
      tenantId: 'other-tenant',
      onboardingStatus: 'enabled',
      providerAccountId: 'fake',
      capabilities: ['payouts'],
    } as never);
    expect(upsertSeller.mock.calls[0]?.[0]).toEqual({ tenantId: 'trusted-tenant', country: 'BR', termsVersion: 'v1', acceptTerms: true });
  });

  test('publication audit actor always comes from authentication', async () => {
    const createSubmission = mock(async (input: unknown) => input);
    const context = { require: async () => ({ tenantId: 'trusted-tenant', userId: 'trusted-user', role: 'owner' }) };
    const controller = new MarketplaceController({} as never, { createSubmission } as never, {} as never, context as never, {} as never);
    await controller.submission('Bearer fixture', 'trusted-tenant', 'key', {
      artifactRef: 'tool:qa',
      version: '1.0.0',
      digest: 'a'.repeat(64),
      priceMinor: 0,
      currency: 'USD',
      licenseCode: 'MIT',
      actorId: 'forged',
      sellerTenantId: 'forged',
    } as never);
    expect(createSubmission.mock.calls[0]?.[0]).toMatchObject({ actorId: 'trusted-user', sellerTenantId: 'trusted-tenant' });
  });
});

describe('MarketplaceEconomicsService', () => {
  const service = new MarketplaceEconomicsService();

  it('snapshots percentage economics in minor units', () => {
    expect(service.calculate(1_999, { code: 'standard', version: 1, basisPoints: 1500, minimumMinor: 0 })).toEqual({
      grossMinor: 1_999,
      platformFeeMinor: 300,
      sellerPayableMinor: 1_699,
    });
  });

  it('applies a minimum without exceeding gross and keeps free listings free', () => {
    expect(service.calculate(25, { code: 'standard', version: 1, basisPoints: 1000, minimumMinor: 50 }).platformFeeMinor).toBe(25);
    expect(service.calculate(0, { code: 'standard', version: 1, basisPoints: 1000, minimumMinor: 50 }).platformFeeMinor).toBe(0);
  });

  it('rejects principal currency units and invalid policy shapes', () => {
    expect(() => service.calculate(1.5, { code: 'x', version: 1, basisPoints: 100, minimumMinor: 0 })).toThrow(BadRequestException);
    expect(() => service.calculate(100, { code: 'x', version: 1, basisPoints: 10_001, minimumMinor: 0 })).toThrow(BadRequestException);
  });

  it('detects balanced ledger entries', () => {
    expect(
      service.balanced([
        { direction: 'debit', amountMinor: 100 },
        { direction: 'credit', amountMinor: 85 },
        { direction: 'credit', amountMinor: 15 },
      ]),
    ).toBe(true);
  });
});

const pluginMetadata: MarketplacePluginMetadata = {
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
    const result = await new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), pluginMetadata);
    expect(result.reportVersion).toBe(1);
    expect(result.compatibilityReport.validated).toBe(true);
  });

  it('requires redistribution attestation before moderation', async () => {
    const zip = new JSZip();
    zip.file('.codex-plugin/plugin.json', JSON.stringify({ name: 'market-plugin', version: '1.0.0' }));
    await expect(
      new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), { ...pluginMetadata, redistributionAttested: false }),
    ).rejects.toThrow('rights');
  });

  it('rejects a manifest/version mismatch', async () => {
    const zip = new JSZip();
    zip.file('.codex-plugin/plugin.json', JSON.stringify({ name: 'market-plugin', version: '2.0.0' }));
    await expect(new MarketplacePluginValidatorService().validate(await zip.generateAsync({ type: 'uint8array' }), pluginMetadata)).rejects.toThrow(
      'does not match',
    );
  });
});

const tool = {
  schemaVersion: 1,
  type: 'tool',
  ref: 'tool:owned/zip',
  name: 'Owned ZIP',
  runtimeName: 'owned_zip',
  description: 'ZIP validation',
  version: '1.0.0',
  executor: { type: 'script', runtime: 'typescript', entrypoint: 'index.ts', files: { 'index.ts': 'console.log("{}")' } },
};
const bytesFor = (zip: JSZip) => zip.generateAsync({ type: 'uint8array', platform: 'UNIX', compression: 'DEFLATE' });
const baseZip = (kind: 'tool' | 'plugin') =>
  new JSZip().file(
    kind === 'tool' ? 'tool.json' : '.codex-plugin/plugin.json',
    JSON.stringify(kind === 'tool' ? { artifact: tool } : { name: 'owned-zip', version: '1.0.0' }),
  );
const validateArchive = (kind: 'tool' | 'plugin', bytes: Uint8Array) =>
  kind === 'tool'
    ? new MarketplaceToolValidatorService().validate(
        bytes,
        'tool',
        { artifactType: 'tool', redistributionAttested: true },
        { artifactRef: tool.ref, version: tool.version },
      )
    : new MarketplacePluginValidatorService().validate(bytes, pluginMetadata);

describe('Marketplace ZIP preflight', () => {
  for (const kind of ['tool', 'plugin'] as const) {
    it(`accepts a complete ${kind} ZIP with Unicode files and a comment`, async () => {
      const zip = baseZip(kind).file('docs/instruções.md', '# Uso');
      zip.comment = 'Owned archive';
      expect((await validateArchive(kind, await bytesFor(zip))).compatibilityReport?.validated).toBe(true);
    });
    for (const filePath of ['../outside.txt', 'nested/../../outside.txt', 'C:/outside.txt', 'C:relative.txt', '/outside.txt', '\\server\\share.txt']) {
      it(`rejects original ${kind} path ${filePath}`, async () => {
        const zip = baseZip(kind).file(filePath, 'owned', { createFolders: false });
        await expect(validateArchive(kind, await bytesFor(zip))).rejects.toThrow('invalid path');
      });
    }
    it(`rejects ${kind} symlinks before extracting their content`, async () => {
      const zip = baseZip(kind).file('linked', '../outside', { unixPermissions: 0o120777 });
      await expect(validateArchive(kind, await bytesFor(zip))).rejects.toThrow('symlink');
    });
    it(`does not lose an unsafe ${kind} entry when JSZip normalizes a duplicate`, async () => {
      const zip = baseZip(kind).file('../same.txt', 'unsafe', { createFolders: false }).file('same.txt', 'safe');
      await expect(validateArchive(kind, await bytesFor(zip))).rejects.toThrow('invalid path');
    });
  }

  it('accepts bounded ZIP64 end records', async () => {
    const original = await bytesFor(baseZip('tool'));
    const old = new DataView(original.buffer, original.byteOffset, original.byteLength);
    const end = original.length - 22;
    const result = new Uint8Array(original.length + 76);
    result.set(original.subarray(0, end));
    result.set(original.subarray(end), end + 76);
    const view = new DataView(result.buffer);
    view.setUint32(end, 0x06064b50, true);
    view.setUint32(end + 4, 44, true);
    view.setUint16(end + 12, 45, true);
    view.setUint16(end + 14, 45, true);
    view.setUint32(end + 24, old.getUint16(end + 10, true), true);
    view.setUint32(end + 32, old.getUint16(end + 10, true), true);
    view.setUint32(end + 40, old.getUint32(end + 12, true), true);
    view.setUint32(end + 48, old.getUint32(end + 16, true), true);
    view.setUint32(end + 56, 0x07064b50, true);
    view.setUint32(end + 64, end, true);
    view.setUint32(end + 72, 1, true);
    view.setUint16(end + 76 + 8, 0xffff, true);
    view.setUint16(end + 76 + 10, 0xffff, true);
    view.setUint32(end + 76 + 12, 0xffffffff, true);
    view.setUint32(end + 76 + 16, 0xffffffff, true);
    expect((await validateArchive('tool', result)).compatibilityReport?.validated).toBe(true);
  });

  it('accepts a small ZIP64 local header without imposing a new publisher format', async () => {
    const original = await bytesFor(baseZip('tool'));
    const old = new DataView(original.buffer, original.byteOffset, original.byteLength);
    const insert = 30 + old.getUint16(26, true);
    expect(old.getUint16(28, true)).toBe(0);
    const result = new Uint8Array(original.length + 20);
    result.set(original.subarray(0, insert));
    result.set(original.subarray(insert), insert + 20);
    const view = new DataView(result.buffer);
    view.setUint16(4, 45, true);
    view.setUint16(28, 20, true);
    view.setUint16(insert, 1, true);
    view.setUint16(insert + 2, 16, true);
    view.setUint32(insert + 4, old.getUint32(22, true), true);
    view.setUint32(insert + 12, old.getUint32(18, true), true);
    view.setUint32(18, 0xffffffff, true);
    view.setUint32(22, 0xffffffff, true);
    const end = original.length - 22;
    view.setUint32(end + 20 + 16, old.getUint32(end + 16, true) + 20, true);
    expect((await validateArchive('tool', result)).compatibilityReport?.validated).toBe(true);
  });

  it('rejects a local filename differing from the central-directory filename', async () => {
    const bytes = await bytesFor(new JSZip().file('good.txt', 'owned'));
    bytes[30] = 'e'.charCodeAt(0);
    await expect(assertMarketplaceZipSafe(bytes, { files: 10, extractedBytes: 1000 })).rejects.toThrow('names differ');
  });

  it('bounds inflation even when declared uncompressed size is forged', async () => {
    const bytes = await bytesFor(new JSZip().file('large.txt', 'x'.repeat(3 * 1024 * 1024)));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = 0; offset < bytes.length - 46; offset++)
      if (view.getUint32(offset, true) === 0x02014b50) {
        view.setUint32(offset + 24, 1, true);
        view.setUint32(22, 1, true);
        break;
      }
    await expect(assertMarketplaceZipSafe(bytes, { files: 10, extractedBytes: 32 * 1024 * 1024, fileBytes: 2 * 1024 * 1024 })).rejects.toThrow(
      'oversized compressed content',
    );
  });

  it('rejects declared extraction limits before inflation and truncated ZIP metadata', async () => {
    const bytes = await bytesFor(new JSZip().file('large.txt', 'x'.repeat(100)));
    await expect(assertMarketplaceZipSafe(bytes, { files: 10, extractedBytes: 50 })).rejects.toThrow('package limits');
    await expect(assertMarketplaceZipSafe(new Uint8Array([1, 2, 3]), { files: 10, extractedBytes: 1000 })).rejects.toThrow('end record missing');
  });

  for (const [label, mutate, message] of [
    [
      'schema',
      (artifact: any) => {
        artifact.inputSchema = { type: 'not-a-json-schema-type' };
      },
      'Invalid JSON Schema',
    ],
    [
      'network permission',
      (artifact: any) => {
        artifact.executor.files['index.ts'] = 'fetch("https://example.invalid")';
      },
      'network without declared hosts',
    ],
    [
      'subprocess permission',
      (artifact: any) => {
        artifact.executor.files['index.ts'] = 'child_process.spawn("echo")';
      },
      'spawn processes without permission',
    ],
    [
      'filesystem permission',
      (artifact: any) => {
        artifact.executor.files['index.ts'] = 'import fs from "node:fs"';
      },
      'filesystem without permission',
    ],
  ] as const) {
    it(`rejects invalid tool ${label}`, async () => {
      const artifact = structuredClone(tool);
      mutate(artifact);
      await expect(validateArchive('tool', await bytesFor(new JSZip().file('tool.json', JSON.stringify({ artifact }))))).rejects.toThrow(message);
    });
  }

  it('rejects embedded credentials and private dependency URLs', async () => {
    for (const [filePath, content, message] of [
      ['secret.txt', 'token="owned-fixture-value-only"', 'Potential credential'],
      ['package-lock.json', '{"url":"http://127.0.0.1/dependency"}', 'Private dependency URL'],
    ]) {
      await expect(validateArchive('tool', await bytesFor(baseZip('tool').file(filePath!, content!)))).rejects.toThrow(message);
    }
  });

  it('rejects a composition dependency outside its pack', async () => {
    const child = { ...tool, executor: { type: 'composition', nodes: [{ id: 'missing', toolRef: 'tool:outside/pack' }] } };
    const artifact = {
      schemaVersion: 1,
      type: 'toolPack',
      ref: 'pack:owned/zip',
      name: 'Owned pack',
      description: 'Owned dependency check',
      version: '1.0.0',
      tools: [child],
    };
    const bytes = await bytesFor(new JSZip().file('tool-pack.json', JSON.stringify({ artifact })));
    await expect(
      new MarketplaceToolValidatorService().validate(
        bytes,
        'toolPack',
        { artifactType: 'toolPack', redistributionAttested: true },
        { artifactRef: artifact.ref, version: artifact.version },
      ),
    ).rejects.toThrow('outside its pack');
  });
});
