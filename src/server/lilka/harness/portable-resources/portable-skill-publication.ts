import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { PortableFilesystem } from '../portable/portable-filesystem.service';
import { withPortableRootLock } from '../portable/portable-root-lock';

const JOURNAL = '.lilka-skill-publication.json';
const TRANSACTIONS = '.lilka-skill-transactions';
const PublicationSchema = z
  .object({
    version: z.literal(1),
    id: z.string().uuid(),
    target: z.string().regex(/^skills\/[a-z0-9]+(?:-[a-z0-9]+)*$/),
  })
  .strict();

async function exists(filesystem: PortableFilesystem, root: string, path: string): Promise<boolean> {
  return filesystem
    .stat(root, path)
    .then(() => true)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
}

async function syncDirectory(path: string): Promise<void> {
  const handle = await open(path, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Called under the package lock. A journal is published only after the complete
 * replacement has been staged. Recovery finishes the same directory swap. */
async function recover(filesystem: PortableFilesystem, root: string): Promise<void> {
  if (!(await exists(filesystem, root, JOURNAL))) {
    if (await exists(filesystem, root, TRANSACTIONS)) await filesystem.remove(root, TRANSACTIONS);
    return;
  }
  const publication = PublicationSchema.parse(JSON.parse(await filesystem.readText(root, JOURNAL)));
  const transaction = `${TRANSACTIONS}/${publication.id}`;
  const staged = `${transaction}/next`;
  const backup = `${transaction}/previous`;
  if (await exists(filesystem, root, staged)) {
    if (await exists(filesystem, root, publication.target)) {
      if (await exists(filesystem, root, backup)) throw new Error('Ambiguous interrupted Skill publication; preserved both packages');
      await filesystem.rename(root, publication.target, backup);
    }
    await filesystem.rename(root, staged, publication.target);
    await syncDirectory(join(root, dirname(publication.target)));
  } else if (!(await exists(filesystem, root, publication.target))) {
    // Fail closed on externally damaged recovery data; never interpret absence
    // as an intentional user deletion or import an incomplete package.
    throw new Error('Interrupted Skill publication has no complete replacement; preserved recovery data');
  }
  // Commit is the removal of the journal. Keeping the backup until then makes
  // every crash point distinguishable from an ordinary external edit.
  await filesystem.remove(root, JOURNAL);
  await syncDirectory(root);
  if (await exists(filesystem, root, transaction)) await filesystem.remove(root, transaction);
}

/** Separate from the configuration lock, so standalone readers and projections
 * serialize with publishing without nesting the already-held root lock. */
export async function withStablePortableSkills<T>(root: string, filesystem: PortableFilesystem, operation: () => Promise<T>): Promise<T> {
  await filesystem.ensureRoot(root);
  return withPortableRootLock(
    root,
    async () => {
      await recover(filesystem, root);
      return operation();
    },
    '.lilka-skills.lock',
  );
}

export async function publishPortableSkill(
  root: string,
  filesystem: PortableFilesystem,
  target: string,
  files: Array<{ path: string; content: string }>,
): Promise<void> {
  const publication = PublicationSchema.parse({ version: 1, id: randomUUID(), target });
  await withStablePortableSkills(root, filesystem, async () => {
    const transaction = `${TRANSACTIONS}/${publication.id}`;
    for (const file of files) await filesystem.writeTextAtomic(root, `${transaction}/next/${file.path}`, file.content);
    // File writes already fsync their handles. Persist directory entries before
    // advertising a recoverable publication to the other installation.
    await syncDirectory(join(root, transaction, 'next'));
    await syncDirectory(join(root, transaction));
    await filesystem.writeTextAtomic(root, JOURNAL, `${JSON.stringify(publication)}\n`);
    await syncDirectory(root);
    await recover(filesystem, root);
  });
}

/** Removing the visible directory is a single rename; recursive cleanup only
 * touches an invisible retired package, including after process termination. */
export async function removePortableSkill(root: string, filesystem: PortableFilesystem, target: string): Promise<void> {
  const publication = PublicationSchema.parse({ version: 1, id: randomUUID(), target });
  await withStablePortableSkills(root, filesystem, async () => {
    if (!(await exists(filesystem, root, target))) return;
    const retired = `${TRANSACTIONS}/${publication.id}/previous`;
    await filesystem.rename(root, target, retired);
    await syncDirectory(join(root, dirname(target)));
    await filesystem.remove(root, `${TRANSACTIONS}/${publication.id}`);
  });
}
