import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, readlink, realpath } from 'node:fs/promises';
import path from 'node:path';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (message) => {
  throw new Error(`Immutable reference rejected: ${message}`);
};
const within = (root, file) => {
  const rel = path.relative(root, file);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};
async function hash(file) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}
function relative(value) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) || value.split(/[\\/]/).some((p) => !p || p === '.' || p === '..'))
    fail('invalid relative path');
  return value;
}
async function inventory(root) {
  const entries = [];
  async function walk(dir) {
    for (const name of (await readdir(dir)).sort()) {
      const file = path.join(dir, name),
        stat = await lstat(file),
        entry = { path: path.relative(root, file) };
      if (stat.isSymbolicLink()) {
        const target = await readlink(file);
        if (path.isAbsolute(target) || !within(root, path.resolve(path.dirname(file), target)) || !within(root, await realpath(file)))
          fail(`symlink escape: ${entry.path}`);
        entries.push({ ...entry, type: 'symlink', target });
      } else if (stat.isDirectory()) {
        entries.push({ ...entry, type: 'directory' });
        await walk(file);
      } else if (stat.isFile()) entries.push({ ...entry, type: 'file', size: stat.size, sha256: await hash(file), executable: Boolean(stat.mode & 0o111) });
      else fail('special file');
    }
  }
  await walk(root);
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
/** Pin comes from the caller's reviewed evidence, never from the reference's own .sha256 file. */
export async function verifyImmutableReference({ referenceRoot, referenceSha256, workspaceRoot = process.cwd(), appPath }) {
  if (!/^[a-f0-9]{64}$/.test(referenceSha256 ?? '')) fail('external SHA256 pin required');
  const workspace = await realpath(workspaceRoot),
    root = await realpath(referenceRoot);
  if (!within(path.join(workspace, 'dist-harness-baselines'), root) || root === path.join(workspace, 'dist-harness-baselines'))
    fail('reference outside workspace baseline directory');
  const referenceBytes = await readFile(path.join(root, 'baseline-reference.json'));
  if (digest(referenceBytes) !== referenceSha256) fail('reference pin mismatch');
  const reference = JSON.parse(referenceBytes);
  if (reference.schemaVersion !== 1) fail('reference version');
  const sourceRoot = path.join(root, relative(reference.sourceRoot)),
    bundleRoot = path.join(root, relative(reference.appRoot));
  for (const dir of [sourceRoot, bundleRoot]) if ((await lstat(dir)).isSymbolicLink() || (await realpath(dir)) !== dir) fail('root symlink');
  if (appPath && (await realpath(appPath)) !== bundleRoot) fail('app path differs from reference');
  const receiptBytes = await readFile(path.join(root, 'original-build-receipt.json')),
    sourceBytes = await readFile(path.join(root, 'source-manifest.json'));
  if (digest(receiptBytes) !== reference.originalReceiptSha256 || digest(sourceBytes) !== reference.sourceManifestSha256) fail('receipt/manifest mismatch');
  const receipt = JSON.parse(receiptBytes),
    manifest = JSON.parse(sourceBytes),
    tree = JSON.parse(await readFile(path.join(root, 'bundle-tree.json')));
  if (manifest.schemaVersion !== 1 || tree.schemaVersion !== 1 || manifest.algorithm !== 'sourceFingerprint-v1-path-NUL-bytes-NUL-with-deleted-marker')
    fail('manifest version/algorithm');
  const expected = new Map(),
    h = createHash('sha256');
  let previous = '';
  const sourceInventory = await inventory(sourceRoot),
    actualFiles = sourceInventory.filter((e) => e.type !== 'directory');
  for (const entry of manifest.entries) {
    const rel = relative(entry.path);
    if (rel <= previous) fail('unsorted/duplicate source entries');
    previous = rel;
    h.update(rel).update('\0');
    if (entry.type === 'deleted') {
      if (sourceInventory.some((e) => e.path === rel)) fail('deleted source exists');
      h.update('<deleted>');
    } else {
      const file = path.join(sourceRoot, rel);
      expected.set(rel, entry);
      const actual = actualFiles.find((e) => e.path === rel);
      if (!actual || actual.type !== entry.type) fail(`source missing/type: ${rel}`);
      if (entry.type === 'file' && JSON.stringify(actual) !== JSON.stringify(entry)) fail(`source changed: ${rel}`);
      if (entry.type === 'symlink' && (actual.target !== entry.target || (await hash(file)) !== entry.sha256)) fail(`source symlink changed: ${rel}`);
      for await (const chunk of createReadStream(file)) h.update(chunk);
    }
    h.update('\0');
  }
  const expectedDirectories = new Set();
  for (const rel of expected.keys()) {
    let dir = path.dirname(rel);
    while (dir !== '.') {
      expectedDirectories.add(dir);
      dir = path.dirname(dir);
    }
  }
  if (sourceInventory.some((entry) => entry.type === 'directory' && !expectedDirectories.has(entry.path))) fail('extra source directory');
  if (actualFiles.length !== expected.size) fail('extra source file');
  const fingerprint = h.digest('hex');
  if ([reference.sourceFingerprint, receipt.sourceFingerprint, manifest.sourceFingerprint].some((v) => v !== fingerprint)) fail('archived source fingerprint');
  const actualTree = await inventory(bundleRoot),
    treeHash = digest(JSON.stringify(actualTree));
  if (
    treeHash !== reference.bundleTreeSha256 ||
    digest(JSON.stringify(tree.entries)) !== treeHash ||
    JSON.stringify(actualTree) !== JSON.stringify(tree.entries)
  )
    fail('bundle inventory mismatch');
  const asar = path.join(bundleRoot, 'Contents/Resources/app.asar'),
    server = path.join(bundleRoot, 'Contents/Resources/runtime/server/main.js');
  if (
    (await hash(asar)) !== receipt.appSha256 ||
    (await hash(server)) !== receipt.serverSha256 ||
    reference.originalAppSha256 !== receipt.appSha256 ||
    reference.originalServerSha256 !== receipt.serverSha256
  )
    fail('original receipt artifact hashes');
  return {
    referenceRoot: root,
    referenceSha256,
    sourceRoot,
    appRoot: bundleRoot,
    receipt,
    sourceFingerprint: fingerprint,
    bundleTreeSha256: treeHash,
    sourceEntryCount: manifest.entries.length,
    bundleEntryCount: actualTree.length,
    mode: 'immutableReference',
    integrity: 'Caller-pinned local SHA256 attestation; not a signature',
  };
}
