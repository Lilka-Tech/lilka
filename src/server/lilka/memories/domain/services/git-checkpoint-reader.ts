import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

/** Resolve only detached HEAD or a loose local branch. Packed refs and symbolic
 * chains need separate coverage; they must not trigger ambient Git resolution. */
export async function checkpointHead(
  root: string,
  authorize: () => Promise<void>,
  read: (root: string, path: string, limit: string) => Promise<unknown> = (directory, path, limit) =>
    harnessFilesystemIo(directory, path, 'readBounded', limit),
): Promise<string> {
  const bounded = async (path: string) => {
    await authorize();
    const value = await read(root, path, '1024');
    await authorize();
    if (typeof value !== 'string' || Buffer.byteLength(value) > 1024) throw new Error('Invalid checkpoint reference');
    return value;
  };
  const original = await bounded('.git/HEAD');
  const direct = /^([a-f0-9]{40})\n?$/.exec(original);
  if (direct) return direct[1]!;
  const symbolic = /^ref: (refs\/heads\/[A-Za-z0-9_/-]+)\n?$/.exec(original);
  if (!symbolic || symbolic[1]!.split('/').some((part) => !part || part.startsWith('-'))) {
    throw new Error('Unsupported checkpoint reference');
  }
  const value = await bounded(`.git/${symbolic[1]}`);
  const commit = /^([a-f0-9]{40})\n?$/.exec(value);
  if (!commit || (await bounded('.git/HEAD')) !== original || (await bounded(`.git/${symbolic[1]}`)) !== value)
    throw new Error('Checkpoint reference changed or is unsupported');
  return commit[1]!;
}

/** Internal, directory-relative loose-object reader. The caller must hold the
 * gateway's stopped-store lease and resolve the wiki root from that store. */
export function checkpointObjectReader(
  root: string,
  read: (root: string, path: string, limit: string) => Promise<unknown> = (directory, path, limit) =>
    harnessFilesystemIo(directory, path, 'readBinaryBounded', limit),
) {
  return async (id: string, maxBytes: number): Promise<Buffer> => {
    if (!/^[a-f0-9]{40}$/.test(id) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 4 * 1024 * 1024) {
      throw new Error('Invalid checkpoint read');
    }
    // Never consult alternates, environment, Git configuration or arbitrary refs.
    const hex = await read(root, `.git/objects/${id.slice(0, 2)}/${id.slice(2)}`, String(maxBytes));
    if (typeof hex !== 'string' || !hex.length || hex.length > maxBytes * 2 || hex.length % 2 || !/^[a-f0-9]+$/.test(hex)) {
      throw new Error('Invalid checkpoint binary response');
    }
    return Buffer.from(hex, 'hex');
  };
}
