import { describe, expect, it } from 'bun:test';
import JSZip from 'jszip';
import { MarketplacePluginValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-plugin-validator.service';
import { MarketplaceToolValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-tool-validator.service';
import { assertMarketplaceZipSafe } from '@/server/marketplace/marketplace/domain/services/marketplace-zip-safety';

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
const pluginMetadata = {
  artifactType: 'plugin' as const,
  format: 'codex' as const,
  nativeVersion: '1.0.0',
  reportVersion: 0,
  compatibilityReport: {},
  componentSummary: {},
  permissionSummary: {},
  redistributionAttested: true,
};
const bytesFor = (zip: JSZip) => zip.generateAsync({ type: 'uint8array', platform: 'UNIX', compression: 'DEFLATE' });
const baseZip = (kind: 'tool' | 'plugin') =>
  new JSZip().file(
    kind === 'tool' ? 'tool.json' : '.codex-plugin/plugin.json',
    JSON.stringify(kind === 'tool' ? { artifact: tool } : { name: 'owned-zip', version: '1.0.0' }),
  );
const validate = (kind: 'tool' | 'plugin', bytes: Uint8Array) =>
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
      expect((await validate(kind, await bytesFor(zip))).compatibilityReport?.validated).toBe(true);
    });
    for (const path of ['../outside.txt', 'nested/../../outside.txt', 'C:/outside.txt', 'C:relative.txt', '/outside.txt', '\\server\\share.txt']) {
      it(`rejects original ${kind} path ${path}`, async () => {
        const zip = baseZip(kind).file(path, 'owned', { createFolders: false });
        await expect(validate(kind, await bytesFor(zip))).rejects.toThrow('invalid path');
      });
    }
    it(`rejects ${kind} symlinks before extracting their content`, async () => {
      const zip = baseZip(kind).file('linked', '../outside', { unixPermissions: 0o120777 });
      await expect(validate(kind, await bytesFor(zip))).rejects.toThrow('symlink');
    });
    it(`does not lose an unsafe ${kind} entry when JSZip normalizes a duplicate`, async () => {
      const zip = baseZip(kind).file('../same.txt', 'unsafe', { createFolders: false }).file('same.txt', 'safe');
      await expect(validate(kind, await bytesFor(zip))).rejects.toThrow('invalid path');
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
    expect((await validate('tool', result)).compatibilityReport?.validated).toBe(true);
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
    expect((await validate('tool', result)).compatibilityReport?.validated).toBe(true);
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
  it('rejects declared extraction limits before inflation', async () => {
    const bytes = await bytesFor(new JSZip().file('large.txt', 'x'.repeat(100)));
    await expect(assertMarketplaceZipSafe(bytes, { files: 10, extractedBytes: 50 })).rejects.toThrow('package limits');
  });
  it('rejects truncated ZIP metadata', async () => {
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
      await expect(validate('tool', await bytesFor(new JSZip().file('tool.json', JSON.stringify({ artifact }))))).rejects.toThrow(message);
    });
  }
  it('rejects embedded credentials and private dependency URLs', async () => {
    for (const [path, content, message] of [
      ['secret.txt', 'token="owned-fixture-value-only"', 'Potential credential'],
      ['package-lock.json', '{"url":"http://127.0.0.1/dependency"}', 'Private dependency URL'],
    ]) {
      await expect(validate('tool', await bytesFor(baseZip('tool').file(path!, content!)))).rejects.toThrow(message);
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
