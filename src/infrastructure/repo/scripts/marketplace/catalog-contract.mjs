import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { IMMUTABLE_REF, IN_REPO_REF, isCatalogRepository, isLegacyCatalogRepository, PACKAGES_ROOT } from './config.mjs';

export const TYPES = ['agent', 'agency', 'skill', 'theme', 'iconTheme', 'plugin', 'tool', 'toolPack'];
const ALLOWED_FIELDS = ['id', 'name', 'description', 'type', 'source', 'digest', 'version', 'downloads', 'tags', 'publishedAt', 'pluginFormat', 'license'];
const MAX_PACKAGE_BYTES = 10 * 1024 * 1024;
const MAX_PLUGIN_FILE_BYTES = 8 * 1024 * 1024;
const MAX_PLUGIN_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_PLUGIN_FILES = 512;

export const canonicalDigest = (value) => `sha256:${createHash('sha256').update(JSON.stringify(value)).digest('hex')}`;

export function validateEntry(entry) {
  if (Object.keys(entry).some((key) => !ALLOWED_FIELDS.includes(key))) throw new Error(`Payload or unknown metadata field in ${entry.id}`);
  for (const key of ['id', 'name', 'version']) if (typeof entry[key] !== 'string' || !entry[key].trim()) throw new Error(`Missing ${key}`);
  if (!TYPES.includes(entry.type) || !/^sha256:[a-f0-9]{64}$/.test(entry.digest)) throw new Error(`Invalid type/digest: ${entry.id}`);
  const source = entry.source;
  if (!source || Object.keys(source).some((key) => !['kind', 'owner', 'repo', 'ref', 'path', 'format'].includes(key)))
    throw new Error(`Invalid source: ${entry.id}`);
  if (source.kind !== 'github' || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(source.owner) || !/^[A-Za-z0-9_.-]+$/.test(source.repo))
    throw new Error('Invalid GitHub publisher');
  if (isLegacyCatalogRepository(source)) throw new Error('The legacy catalog repository cannot host package payloads');
  if (typeof source.path !== 'string' || !source.path) throw new Error('Unsafe publisher path');
  const hasControlCharacter = [...source.path].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });
  if (
    source.path.startsWith('/') ||
    source.path.includes('\\') ||
    source.path.split('/').some((part) => ['..', ''].includes(part)) ||
    /[?#%]/.test(source.path) ||
    hasControlCharacter
  )
    throw new Error('Unsafe publisher path');
  if (!['auto', 'claude', 'codex'].includes(source.format)) throw new Error('Invalid format');
  if (isCatalogRepository(source)) {
    if (source.ref !== IN_REPO_REF && !IMMUTABLE_REF.test(source.ref)) throw new Error('In-repository refs must be "in-repo" or an immutable full commit SHA');
    if (source.path !== PACKAGES_ROOT && !source.path.startsWith(`${PACKAGES_ROOT}/`))
      throw new Error('In-repository payloads must live under the marketplace packages directory');
  } else if (!IMMUTABLE_REF.test(source.ref)) throw new Error('Publisher ref must be an immutable full commit SHA');
  if (!Number.isFinite(Date.parse(entry.publishedAt))) throw new Error('Invalid publication date');
  if (entry.tags && (!Array.isArray(entry.tags) || entry.tags.some((tag) => typeof tag !== 'string'))) throw new Error('Invalid tags');
  return entry;
}

export async function verifyPayload(entry, fetcher = fetch) {
  validateEntry(entry);
  if (entry.type === 'plugin') return verifyPlugin(entry, fetcher);
  const payload = await readPackage(entry, fetcher);
  verifyIdentity(entry, payload);
  return payload;
}

function verifyIdentity(entry, payload) {
  if (payload.type !== entry.type || (payload.version ?? payload.semver) !== entry.version) throw new Error(`Publisher identity mismatch: ${entry.id}`);
  const digest = canonicalDigest(['tool', 'toolPack'].includes(entry.type) ? canonicalToolValue(payload) : payload);
  if (digest !== entry.digest) throw new Error(`Publisher digest mismatch: ${entry.id}`);
}

async function readPackage(entry, fetcher) {
  if (isInRepoUnpublished(entry)) {
    const path = join(process.cwd(), entry.source.path, 'package.json');
    const body = await readFile(path, 'utf8');
    if (Buffer.byteLength(body) > MAX_PACKAGE_BYTES) throw new Error('Publisher package exceeds 10 MiB');
    return JSON.parse(body);
  }
  const source = entry.source;
  const path = source.path === '.' ? 'package.json' : `${source.path}/package.json`;
  const url = `https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/${path}`;
  const response = await fetcher(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!response.ok) throw new Error(`Publisher payload unavailable: ${entry.id} HTTP ${response.status}`);
  const body = await response.text();
  if (Buffer.byteLength(body) > MAX_PACKAGE_BYTES) throw new Error('Publisher package exceeds 10 MiB');
  return JSON.parse(body);
}

function isInRepoUnpublished(entry) {
  return isCatalogRepository(entry.source) && entry.source.ref === IN_REPO_REF;
}

export function canonicalToolValue(value) {
  if (Array.isArray(value)) return value.map(canonicalToolValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonicalToolValue(item)]),
  );
}

export async function verifyPlugin(entry, fetcher = fetch) {
  const source = entry.source;
  const format = entry.pluginFormat ?? source.format;
  const manifestPath = format === 'claude' ? '.claude-plugin/plugin.json' : '.codex-plugin/plugin.json';
  if (isInRepoUnpublished(entry)) return verifyLocalPlugin(entry, manifestPath);
  const headers = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const treeResponse = await fetcher(`https://api.github.com/repos/${source.owner}/${source.repo}/git/trees/${source.ref}?recursive=1`, {
    headers,
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  if (!treeResponse.ok) throw new Error(`Plugin tree unavailable HTTP ${treeResponse.status}`);
  const tree = await treeResponse.json();
  if (tree.truncated) throw new Error('Truncated plugin tree');
  const prefix = source.path === '.' ? '' : `${source.path}/`;
  const files = (tree.tree ?? [])
    .filter((item) => item.path.startsWith(prefix) && item.type !== 'tree')
    .map((item) => ({ ...item, path: item.path.slice(prefix.length) }))
    .filter((item) => !item.path.split('/').some((segment) => segment.toLowerCase() === '.git'))
    .sort((left, right) => left.path.localeCompare(right.path));
  if (!files.length || files.length > MAX_PLUGIN_FILES) throw new Error('Invalid plugin file count');
  const hash = createHash('sha256');
  let total = 0;
  let manifest;
  for (const file of files) {
    if (!['100644', '100755'].includes(file.mode) || file.type !== 'blob' || file.path.split('/').includes('..'))
      throw new Error('Plugin must contain regular safe files only');
    if (file.size > MAX_PLUGIN_FILE_BYTES) throw new Error('Plugin file too large');
    const response = await fetcher(`https://raw.githubusercontent.com/${source.owner}/${source.repo}/${source.ref}/${prefix}${file.path}`, {
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Plugin file unavailable');
    const bytes = Buffer.from(await response.arrayBuffer());
    total += bytes.length;
    if (bytes.length > MAX_PLUGIN_FILE_BYTES || total > MAX_PLUGIN_TOTAL_BYTES) throw new Error('Plugin size limit exceeded');
    hash.update(file.path);
    hash.update('\0');
    hash.update(bytes);
    hash.update('\0');
    if (file.path === manifestPath) manifest = JSON.parse(bytes.toString('utf8'));
  }
  return finishPlugin(entry, hash.digest('hex'), manifest);
}

async function verifyLocalPlugin(entry, manifestPath) {
  const root = join(process.cwd(), entry.source.path);
  const files = [];
  const walk = async (directory) => {
    for (const dirent of await readdir(directory, { withFileTypes: true })) {
      if (dirent.name === '.git') continue;
      const fullPath = join(directory, dirent.name);
      const relativePath = fullPath.slice(root.length + 1).replaceAll('\\', '/');
      if (dirent.isSymbolicLink()) throw new Error('Plugin must contain regular safe files only');
      if (dirent.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!dirent.isFile()) throw new Error('Plugin must contain regular safe files only');
      files.push({ path: relativePath, bytes: await readFile(fullPath) });
    }
  };
  await walk(root);
  files.sort((left, right) => left.path.localeCompare(right.path));
  if (!files.length || files.length > MAX_PLUGIN_FILES) throw new Error('Invalid plugin file count');
  const hash = createHash('sha256');
  let total = 0;
  let manifest;
  for (const file of files) {
    total += file.bytes.length;
    if (file.bytes.length > MAX_PLUGIN_FILE_BYTES || total > MAX_PLUGIN_TOTAL_BYTES) throw new Error('Plugin size limit exceeded');
    hash.update(file.path);
    hash.update('\0');
    hash.update(file.bytes);
    hash.update('\0');
    if (file.path === manifestPath) manifest = JSON.parse(file.bytes.toString('utf8'));
  }
  return finishPlugin(entry, hash.digest('hex'), manifest);
}

function finishPlugin(entry, digest, manifest) {
  if (!manifest || manifest.version !== entry.version) throw new Error('Plugin manifest/version mismatch');
  if (`sha256:${digest}` !== entry.digest) throw new Error('Plugin tree digest mismatch');
  return manifest;
}

export async function assertRegularFile(path) {
  const info = await lstat(path);
  if (info.isSymbolicLink() || !info.isFile()) throw new Error(`Expected a regular file: ${path}`);
  return info;
}
