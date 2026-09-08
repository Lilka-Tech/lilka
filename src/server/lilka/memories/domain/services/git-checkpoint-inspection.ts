import { checkpointCommitReferences, checkpointTreeEntry, decodeGitCheckpointObject } from './git-checkpoint-object';

export type CheckpointInspection = { state: 'present' | 'unknown'; commits: number; objects: number; checkpoint?: string };

/** Internal reader must be bound to the stopped, authorized store. No root,
 * process command or filesystem path is accepted from a model. HEAD ancestry
 * alone cannot prove absence from other refs, packs, reflogs or backups. */
export async function inspectCheckpointAncestry(input: {
  head: string;
  path: string[];
  expectedBody: string;
  readObject: (id: string, maxBytes: number) => Promise<Buffer>;
  authorize: () => Promise<void>;
}): Promise<CheckpointInspection> {
  if (
    !/^[a-f0-9]{40}$/.test(input.head) ||
    !input.path.length ||
    input.path.length > 32 ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    input.path.some((part) => !part || part.length > 1024 || part === '.' || part === '..' || /[\\/\x00-\x1f]/.test(part)) ||
    !input.expectedBody ||
    input.expectedBody.length > 100_000
  )
    throw new Error('Invalid checkpoint inspection target');
  const result: CheckpointInspection = { state: 'unknown', commits: 0, objects: 0 };
  let remaining = 32 * 1024 * 1024;
  const object = async (id: string) => {
    await input.authorize();
    if (result.objects >= 512 || remaining < 1) throw new Error('Checkpoint inspection budget exhausted');
    result.objects++;
    const limit = Math.min(4 * 1024 * 1024, remaining);
    const compressed = await input.readObject(id, limit);
    await input.authorize();
    if (compressed.length > limit) throw new Error('Checkpoint reader exceeded budget');
    remaining -= compressed.length;
    if (remaining < 1) throw new Error('Checkpoint inspection budget exhausted');
    const decoded = decodeGitCheckpointObject(id, compressed, Math.min(4 * 1024 * 1024, remaining));
    // Charge the complete inflated representation, including its Git header.
    remaining -= decoded.body.length + Buffer.byteLength(`${decoded.type} ${decoded.body.length}\0`);
    return decoded;
  };
  const pending = [input.head],
    visited = new Set<string>();
  try {
    while (pending.length) {
      const commitId = pending.shift()!;
      if (visited.has(commitId)) continue;
      if (visited.size >= 128) return result;
      visited.add(commitId);
      result.commits++;
      const commit = checkpointCommitReferences(await object(commitId));
      pending.push(...commit.parents);
      let id = commit.tree;
      for (let index = 0; index < input.path.length; index++) {
        const entry = checkpointTreeEntry(await object(id), input.path[index]!);
        if (!entry) break;
        const last = index === input.path.length - 1;
        if ((!last && entry.type !== 'tree') || (last && entry.type !== 'blob')) throw new Error('Checkpoint path type changed');
        if (!last) {
          id = entry.id;
          continue;
        }
        const blob = await object(entry.id);
        if (blob.type !== 'blob') throw new Error('Checkpoint file is not a blob');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(blob.body);
        const boundary = text.startsWith('---\n') ? text.indexOf('\n---\n', 4) : -1;
        const body = boundary >= 0 ? text.slice(boundary + 5) : text;
        if (body === input.expectedBody) {
          await input.authorize();
          return { ...result, state: 'present', checkpoint: commitId };
        }
      }
    }
  } catch {
    // Partial coverage, unreadable/packed object or revocation: no claim of absence.
    return result;
  }
  await input.authorize();
  return result;
}
