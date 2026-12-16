import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';

export interface PortableHistoryBundleEntry {
  path: string;
  bytes: number;
  digest: string;
}

const HISTORY_FILE_PATTERN = /^(?:agents\/[^/]+\/conversations\/[^/]+\.md|lines\/[^/]+\/(?:conversations|tasks)\/[^/]+\.md|conversations\/[^/]+\.md)$/;

@Injectable()
export class PortableHistoryBundleService {
  async inventory(portableRoot: string): Promise<PortableHistoryBundleEntry[]> {
    const root = resolve(portableRoot);
    const entries: PortableHistoryBundleEntry[] = [];
    for (const directory of ['agents', 'lines', 'conversations']) await this.visit(root, resolve(root, directory), entries);
    return entries.sort((left, right) => left.path.localeCompare(right.path));
  }

  stream(portableRoot: string, relativePath: string) {
    const root = resolve(portableRoot);
    const target = resolve(root, relativePath);
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Bundle path escapes portable root: ${relativePath}`);
    return createReadStream(target);
  }

  private async visit(root: string, directory: string, output: PortableHistoryBundleEntry[]): Promise<void> {
    let handle: Awaited<ReturnType<typeof opendir>>;
    try {
      handle = await opendir(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for await (const entry of handle) {
      const path = resolve(directory, entry.name);
      const details = await lstat(path);
      if (details.isSymbolicLink()) throw new Error(`Portable history bundle cannot include a symlink: ${relative(root, path)}`);
      if (details.isDirectory()) {
        await this.visit(root, path, output);
        continue;
      }
      const normalized = relative(root, path).replaceAll('\\', '/');
      if (details.isFile() && HISTORY_FILE_PATTERN.test(normalized)) {
        const hash = createHash('sha256');
        await new Promise<void>((resolvePromise, reject) => {
          const stream = createReadStream(path);
          stream.on('data', (chunk) => hash.update(chunk));
          stream.on('end', resolvePromise);
          stream.on('error', reject);
        });
        output.push({
          path: normalized,
          bytes: details.size,
          digest: `sha256:${hash.digest('hex')}`,
        });
      }
    }
  }
}
