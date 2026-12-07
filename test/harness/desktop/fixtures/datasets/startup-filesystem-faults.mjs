import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const hash = (data) => createHash('sha256').update(data).digest('hex');
async function owned(root, target) {
  const base = await realpath(root),
    actual = await realpath(target),
    relative = path.relative(base, actual),
    stat = await lstat(target);
  if (stat.isSymbolicLink() || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw Error('STARTUP_FAULT_SCOPE_ESCAPE');
  return { actual, stat };
}
/** Stopped-process filesystem state fixture, not an assertion that a live bootstrap was killed. */
export async function prepareStartupFilesystemFault({ dataRoot, projectId, skillName, variant }) {
  if (
    !['missing-file', 'interrupted-publication', 'relocated-project-subtree'].includes(variant) ||
    !/^[a-zA-Z0-9-]+$/.test(projectId) ||
    !/^[a-zA-Z0-9-]+$/.test(skillName)
  )
    throw Error('STARTUP_FAULT_INPUT_INVALID');
  const root = await realpath(dataRoot),
    project = path.join(root, 'skills', 'projects', projectId),
    skill = path.join(project, skillName),
    file = path.join(skill, 'SKILL.md');
  await owned(root, file);
  const before = hash(await readFile(file));
  const backup = path.join(root, 'startup-fixture-backups', randomUUID());
  await mkdir(backup, { recursive: true });
  if (variant === 'missing-file') await rename(file, path.join(backup, 'SKILL.md'));
  if (variant === 'relocated-project-subtree') await rename(project, path.join(backup, 'project'));
  if (variant === 'interrupted-publication') {
    // Match the adapter's stage/previous/next layout while canonical DB remains unchanged.
    const stage = path.join(root, 'skills', `.lilka-skill-${randomUUID()}`);
    await mkdir(stage);
    await rename(skill, path.join(stage, 'previous'));
    await mkdir(path.join(stage, 'next'));
    await writeFile(path.join(stage, 'next', 'SKILL.md'), 'INCOMPLETE_PRIVATE_PUBLICATION');
    return {
      variant,
      kind: 'stopped-filesystem-state',
      before,
      canonicalDatabaseChanged: false,
      liveBootstrapInterruptionObserved: false,
      stage: path.relative(root, stage),
      preservedBackup: true,
    };
  }
  return {
    variant,
    kind: 'stopped-filesystem-state',
    before,
    canonicalDatabaseChanged: false,
    liveBootstrapInterruptionObserved: false,
    backup: path.relative(root, backup),
    storageRootOverrideChanged: false,
  };
}
