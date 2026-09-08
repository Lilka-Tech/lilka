import { type HarnessDirectoryEntry, harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
/** Pinned manifest layout only; ambiguity and incomplete enumeration fail closed. */
export async function checkpointNamespace(
  root: string,
  owner: string,
  authorize: () => Promise<void>,
  io = {
    list: (path: string) => harnessFilesystemIo<HarnessDirectoryEntry[]>(root, path, 'listBounded', '128'),
    read: (path: string) => harnessFilesystemIo<string>(root, path, 'readBounded', '1024'),
  },
): Promise<{ workspaceDirectory: string; ownerDirectory: string }> {
  if (!UUID.test(owner)) throw new Error('Invalid checkpoint owner');
  const select = async (parent: string, expected: string) => {
    await authorize();
    const entries = await io.list(parent);
    await authorize();
    if (!Array.isArray(entries) || entries.length > 128) throw new Error('Checkpoint namespace budget exceeded');
    const matches: string[] = [];
    for (const entry of entries) {
      if (!UUID.test(entry.name)) continue;
      if (entry.symbolic || !entry.directory) throw new Error('Unsupported checkpoint namespace entry');
      await authorize();
      const body = await io.read(`${parent ? `${parent}/` : ''}${entry.name}/_meta.md`);
      await authorize();
      if (body === expected) matches.push(entry.name);
    }
    if (matches.length !== 1) throw new Error('Checkpoint namespace is missing or ambiguous');
    return matches[0]!;
  };
  const workspaceDirectory = await select('', '---\nworkspace: lilka\ntype: Scope Manifest\n---\n');
  const ownerDirectory = await select(workspaceDirectory, `---\nproject: ${owner}\ntype: Scope Manifest\n---\n`);
  return { workspaceDirectory, ownerDirectory };
}
