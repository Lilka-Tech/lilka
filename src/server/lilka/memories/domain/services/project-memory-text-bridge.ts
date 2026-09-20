import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';

const sharedOwner = 'lilka-shared-project';
const hash = (value: string | undefined) => (value === undefined ? null : createHash('sha256').update(value).digest('hex'));

/** The provider is stopped by the caller; only Markdown crosses the installation boundary. */
export async function reconcileProjectMemoryText(input: {
  dataDir: string;
  portableRoot: string;
  owner: string;
  direction: 'export' | 'import';
  reindex: () => Promise<void>;
  applyToRuntime?: (changes: Array<{ path: string; value?: string }>) => Promise<void>;
}): Promise<number> {
  const fs = new PortableFilesystem();
  await fs.ensureRoot(input.portableRoot);
  return withPortableRootLock(
    dirname(input.portableRoot),
    async () => {
      const statePath = '.portable-memory-state.json';
      const state = await fs.readText(input.dataDir, statePath).then(
        (value): Record<string, string | null> => {
          const parsed: unknown = JSON.parse(value);
          if (
            !parsed ||
            typeof parsed !== 'object' ||
            Array.isArray(parsed) ||
            Object.values(parsed).some((item) => item !== null && (typeof item !== 'string' || !/^[a-f0-9]{64}$/.test(item)))
          )
            throw new Error('Invalid private memory sharing checkpoint');
          return parsed as Record<string, string | null>;
        },
        (error: NodeJS.ErrnoException): Record<string, string | null> => {
          if (error.code === 'ENOENT') return {};
          throw error;
        },
      );
      const load = async (root: string, directory: string) => {
        const paths = await fs.list(root, directory).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return [];
          throw error;
        });
        const documents = new Map<string, string>();
        for (const path of paths) {
          const relative = path.slice(directory.length + 1);
          if (!path.endsWith('.md') || relative.split('/').includes('.git') || relative.startsWith('investigative/')) continue;
          if (documents.size >= 10_000) throw new Error('Shared memory exceeds 10000 Markdown files');
          let value = await fs.readText(root, path, 4 * 1024 * 1024);
          if (relative.endsWith('/_meta.md') && value === `---\nproject: ${input.owner}\ntype: Scope Manifest\n---\n`)
            value = `---\nproject: ${sharedOwner}\ntype: Scope Manifest\n---\n`;
          documents.set(relative, value);
        }
        return documents;
      };
      let local = await load(input.dataDir, 'wiki');
      const remote = await load(dirname(input.portableRoot), 'memories');
      const namespace = (documents: Map<string, string>) => {
        const paths = [...documents].filter(([, body]) => body === `---\nproject: ${sharedOwner}\ntype: Scope Manifest\n---\n`).map(([path]) => path);
        if (paths.length > 1) throw new Error('Memory sharing conflict: ambiguous project namespaces require reconciliation');
        return paths[0]?.slice(0, -'/_meta.md'.length);
      };
      const localNamespace = namespace(local),
        remoteNamespace = namespace(remote);
      const remap = (path: string, from?: string, to?: string) => {
        if (!from || !to || from === to) return path;
        if (path.startsWith(`${from}/`)) return `${to}/${path.slice(from.length + 1)}`;
        const fromWorkspace = from.split('/')[0],
          toWorkspace = to.split('/')[0];
        return path === `${fromWorkspace}/_meta.md` ? `${toWorkspace}/_meta.md` : path;
      };
      // Provider UUID directories are local implementation details. Match logical page paths
      // even when both installations have already opened their independent project store.
      if (localNamespace && remoteNamespace && localNamespace !== remoteNamespace)
        local = new Map([...local].map(([path, body]) => [remap(path, localNamespace, remoteNamespace), body]));
      const changes: Array<{ path: string; value?: string }> = [];
      for (const path of new Set([...Object.keys(state), ...local.keys(), ...remote.keys()])) {
        const localHash = hash(local.get(path));
        const remoteHash = hash(remote.get(path));
        const base = state[path] ?? null;
        if (localHash === remoteHash) {
          state[path] = localHash;
          continue;
        }
        if (localHash !== base && remoteHash !== base) throw new Error(`Memory sharing conflict requires review: ${path}`);
        if (input.direction === 'export' && localHash !== base) changes.push({ path, value: local.get(path) });
        if (input.direction === 'import' && remoteHash !== base) changes.push({ path, value: remote.get(path) });
      }
      const reindexMarker = '.portable-memory-reindex-pending';
      if (input.direction === 'import' && changes.length) await fs.writeTextAtomic(input.dataDir, reindexMarker, JSON.stringify(changes));
      if (input.direction === 'import' && input.applyToRuntime) {
        const pending = await fs.readText(input.dataDir, reindexMarker).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return '[]';
          throw error;
        });
        await input.applyToRuntime(JSON.parse(pending));
      }
      for (const change of changes) {
        const root = input.direction === 'export' ? input.portableRoot : input.dataDir;
        const path = input.direction === 'export' ? change.path : `wiki/${remap(change.path, remoteNamespace, localNamespace)}`;
        if (change.value === undefined)
          await fs.remove(root, path).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
          });
        else {
          let body = change.value;
          if (input.direction === 'import' && body === `---\nproject: ${sharedOwner}\ntype: Scope Manifest\n---\n`)
            body = `---\nproject: ${input.owner}\ntype: Scope Manifest\n---\n`;
          await fs.writeTextAtomic(root, path, body);
        }
      }
      // Reindex is a provider command, not hand-written SQL. Do not acknowledge a failed rebuild.
      if (input.direction === 'import') {
        const pending = await fs.stat(input.dataDir, reindexMarker).then(
          () => true,
          (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return false;
            throw error;
          },
        );
        if (pending) {
          await input.reindex();
          await fs.remove(input.dataDir, reindexMarker);
        }
      }
      for (const change of changes) state[change.path] = hash(change.value);
      await fs.writeTextAtomic(input.dataDir, statePath, JSON.stringify(state));
      return changes.length;
    },
    '.lilka-memory.lock',
  );
}
