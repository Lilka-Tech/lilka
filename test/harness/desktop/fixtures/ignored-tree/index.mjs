import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

const within = (root, child) => {
  const relative = path.relative(root, child);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};
/** Bounded IO batches; only the current run's regular private workspace. */
export async function createIgnoredTree({ workspace, ownedWorkspaces, count = 10000, signal }) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 100000) throw new Error('IGNORED_TREE_COUNT_INVALID');
  const root = await realpath(ownedWorkspaces),
    target = await realpath(workspace);
  if (root === target || !within(root, target)) throw new Error('IGNORED_TREE_NOT_OWNED');
  const ignored = path.join(target, 'node_modules');
  try {
    const stat = await lstat(ignored);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('IGNORED_TREE_UNSAFE_EXISTING_PATH');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await mkdir(ignored, { recursive: true });
  const digest = createHash('sha256');
  for (let offset = 0; offset < count; offset += 100) {
    signal?.throwIfAborted();
    const directory = path.join(ignored, `fixture-bucket-${String(offset / 100).padStart(4, '0')}`);
    await mkdir(directory); // Fresh fixture only, no overwrite/merge.
    for (let index = offset; index < Math.min(count, offset + 100); index++) {
      const name = `ignored-${String(index).padStart(6, '0')}.txt`,
        content = `ignored-fixture-${index}\n`;
      digest.update(name).update('\0').update(content);
      await writeFile(path.join(directory, name), content, { flag: 'wx' });
    }
  }
  let actualFiles = 0;
  for (const entry of await readdir(ignored, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('fixture-bucket-')) throw new Error('IGNORED_TREE_UNEXPECTED_CONTENT');
    const files = await readdir(path.join(ignored, entry.name), { withFileTypes: true });
    if (files.some((file) => !file.isFile())) throw new Error('IGNORED_TREE_NONREGULAR_CONTENT');
    actualFiles += files.length;
  }
  if (actualFiles !== count) throw new Error('IGNORED_TREE_FILE_COUNT_MISMATCH');
  return {
    fixture: 'owned-ignored-tree',
    root: ignored,
    fileCount: actualFiles,
    directoryCount: Math.ceil(count / 100),
    contentSha256: digest.digest('hex'),
    writesDuringAppRun: 'private filesystem stimulus only; no database writes',
  };
}
