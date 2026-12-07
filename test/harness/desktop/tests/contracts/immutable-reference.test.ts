import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { verifyImmutableReference } from '../../runner/immutable-reference.mjs';
import { verifyBuild } from '../../runner/packaged-runner.mjs';

const hash = (v: any) => createHash('sha256').update(v).digest('hex');
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-immutable-')),
    ref = path.join(root, 'dist-harness-baselines/original'),
    source = path.join(ref, 'source'),
    app = path.join(ref, 'app/Lilka.app');
  await mkdir(source, { recursive: true });
  await writeFile(path.join(source, 'package.json'), 'original');
  const fingerprint = hash('package.json\0original\0');
  const entries = [
    {
      path: 'package.json',
      type: 'file',
      size: 8,
      sha256: hash('original'),
      executable: false,
    },
  ];
  const manifest = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      algorithm: 'sourceFingerprint-v1-path-NUL-bytes-NUL-with-deleted-marker',
      sourceFingerprint: fingerprint,
      entries,
    }),
  );
  for (const rel of ['Contents/MacOS/Lilka', 'Contents/Resources/app.asar', 'Contents/Resources/runtime/server/main.js']) {
    await mkdir(path.dirname(path.join(app, rel)), { recursive: true });
    await writeFile(path.join(app, rel), rel);
  }
  const tree: any[] = [];
  async function walk(dir: string) {
    for (const name of await readdir(dir)) {
      const file = path.join(dir, name),
        stat = await lstat(file),
        entry = { path: path.relative(app, file) };
      if (stat.isDirectory()) {
        tree.push({ ...entry, type: 'directory' });
        await walk(file);
      } else
        tree.push({
          ...entry,
          type: 'file',
          size: stat.size,
          sha256: hash(await readFile(file)),
          executable: false,
        });
    }
  }
  await walk(app);
  tree.sort((a, b) => (a.path < b.path ? -1 : 1));
  const receipt = {
    schemaVersion: 1,
    sourceFingerprint: fingerprint,
    appSha256: hash('Contents/Resources/app.asar'),
    serverSha256: hash('Contents/Resources/runtime/server/main.js'),
  };
  const receiptBytes = Buffer.from(JSON.stringify(receipt));
  const reference = {
    schemaVersion: 1,
    sourceRoot: 'source',
    appRoot: 'app/Lilka.app',
    sourceFingerprint: fingerprint,
    originalReceiptSha256: hash(receiptBytes),
    sourceManifestSha256: hash(manifest),
    bundleTreeSha256: hash(JSON.stringify(tree)),
    originalAppSha256: receipt.appSha256,
    originalServerSha256: receipt.serverSha256,
  };
  const bytes = Buffer.from(JSON.stringify(reference));
  for (const [name, data] of [
    ['baseline-reference.json', bytes],
    ['source-manifest.json', manifest],
    ['original-build-receipt.json', receiptBytes],
    ['bundle-tree.json', JSON.stringify({ schemaVersion: 1, entries: tree })],
  ] as const)
    await writeFile(path.join(ref, name), data);
  return {
    root,
    ref,
    source,
    app,
    receipt,
    args: {
      referenceRoot: ref,
      referenceSha256: hash(bytes),
      workspaceRoot: root,
      appPath: app,
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}
test('immutable source archive remains verifiable after checkout changes; normal build guard still rejects stale checkout', async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, 'package.json'), 'changed checkout');
    expect((await verifyImmutableReference(f.args)).sourceEntryCount).toBe(1);
    expect(
      (
        await verifyBuild({
          ...f.args,
          buildProof: f.receipt,
          immutableReference: f.args,
        })
      ).sourceFingerprint,
    ).toBe(f.receipt.sourceFingerprint);
    await expect(verifyBuild({ ...f.args, buildProof: f.receipt })).rejects.toThrow();
  } finally {
    await f.close();
  }
});
for (const mutation of ['source', 'bundle', 'extra', 'receipt', 'manifest', 'link', 'pin'] as const)
  test(`immutable inventory rejects ${mutation} tampering`, async () => {
    const f = await fixture();
    try {
      if (mutation === 'source') await writeFile(path.join(f.source, 'package.json'), 'modified');
      if (mutation === 'bundle') await writeFile(path.join(f.app, 'Contents/MacOS/Lilka'), 'modified');
      if (mutation === 'extra') await writeFile(path.join(f.source, 'extra'), 'extra');
      if (mutation === 'receipt') await writeFile(path.join(f.ref, 'original-build-receipt.json'), '{}');
      if (mutation === 'manifest') await writeFile(path.join(f.ref, 'bundle-tree.json'), '{}');
      if (mutation === 'link') await symlink(f.root, path.join(f.app, 'escape'));
      if (mutation === 'pin') f.args.referenceSha256 = '0'.repeat(64);
      await expect(verifyImmutableReference(f.args)).rejects.toThrow();
    } finally {
      await f.close();
    }
  });
test('immutable reference refuses absent external pin and different app root', async () => {
  const f = await fixture();
  try {
    await expect(verifyImmutableReference({ ...f.args, referenceSha256: undefined })).rejects.toThrow('pin');
    await expect(verifyImmutableReference({ ...f.args, appPath: f.source })).rejects.toThrow('app path');
  } finally {
    await f.close();
  }
});
