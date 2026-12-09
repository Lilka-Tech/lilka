import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  DEFAULT_MEMORY_POLICY_CONFIG,
  formatFactLine,
  parseConsolidatedUntil,
  serializeMemoryPolicyConfig,
  withConsolidatedUntil,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { DOTAGENTS_LAYOUT, toDotAgentsSlug } from '@/server/shared/dotagents/dotagents-slug';
import { DotAgentsFileMutex } from './dotagents-file-mutex';

export function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function timeStamp(now: Date): string {
  return now.toISOString().slice(11, 19);
}

/** First name of the user, slugged for a portable fact filename. */
export function firstUserName(raw?: string | null): string {
  const first = (raw ?? '').trim().split(/\s+/)[0] ?? '';
  return toDotAgentsSlug(first, 32, '');
}

export function factFileName(now: Date, userName?: string | null): string {
  const user = firstUserName(userName);
  return `${dateStamp(now)}${user ? `-${user}` : ''}.md`;
}

export function memoryRoot(scopeRoot: string): string {
  return join(scopeRoot, DOTAGENTS_LAYOUT.memoryDir);
}

/**
 * FIFO rotation of history entries. Entries are `## ` blocks; when the file is
 * over the byte ceiling the oldest blocks are dropped until it fits.
 */
export function rotateHistory(source: string, maxBytes: number, entry: string): string {
  const normalizedEntry = entry.trim();
  const blocks = source
    .split(/\n(?=## )/g)
    .map((block) => block.trim())
    .filter(Boolean);
  if (normalizedEntry) blocks.push(normalizedEntry);
  let result = blocks.join('\n\n');
  while (blocks.length > 1 && Buffer.byteLength(`${result}\n`, 'utf8') > maxBytes) {
    blocks.shift();
    result = blocks.join('\n\n');
  }
  if (Buffer.byteLength(`${result}\n`, 'utf8') > maxBytes) {
    const raw = `${result}\n`;
    const truncated = Buffer.from(raw, 'utf8').subarray(0, maxBytes).toString('utf8');
    return `${truncated.replace(/\s*$/, '')}\n`;
  }
  return `${result}\n`;
}

@Injectable()
export class DotAgentsMemoryFilesService {
  constructor(private readonly mutex: DotAgentsFileMutex) {}

  async ensureLayout(scopeRoot: string): Promise<string> {
    const root = memoryRoot(scopeRoot);
    await Promise.all([
      mkdir(join(root, DOTAGENTS_LAYOUT.factsDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.domainsDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.chroniclesConsolidatedDir), { recursive: true }),
      mkdir(join(root, DOTAGENTS_LAYOUT.workDir), { recursive: true }),
      mkdir(join(scopeRoot, 'hooks'), { recursive: true }),
    ]);
    await writeFile(join(scopeRoot, DOTAGENTS_LAYOUT.memoryConfigFile), serializeMemoryPolicyConfig(DEFAULT_MEMORY_POLICY_CONFIG), {
      encoding: 'utf8',
      flag: 'wx',
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    });
    return root;
  }

  async appendFact(input: { scopeRoot: string; text: string; userName?: string | null; now?: Date }): Promise<{ path: string; line: string }> {
    const now = input.now ?? new Date();
    const path = join(memoryRoot(input.scopeRoot), DOTAGENTS_LAYOUT.factsDir, factFileName(now, input.userName));
    const line = formatFactLine(timeStamp(now), input.text);
    return this.mutex.runExclusive(path, async () => {
      await mkdir(join(path, '..'), { recursive: true });
      await appendFile(path, `${line}\n`, 'utf8');
      return { path, line };
    });
  }

  async readFacts(scopeRoot: string, fileName: string): Promise<string> {
    return readFile(join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir, fileName), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
  }

  async listFactFiles(scopeRoot: string): Promise<string[]> {
    const entries = await readdir(join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir)).catch(() => []);
    return entries.filter((entry) => entry.endsWith('.md')).sort();
  }

  async readConsolidatedUntil(scopeRoot: string, fileName: string): Promise<string | null> {
    return parseConsolidatedUntil(await this.readFacts(scopeRoot, fileName));
  }

  async writeConsolidatedUntil(scopeRoot: string, fileName: string, time: string): Promise<void> {
    const path = join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.factsDir, fileName);
    await this.mutex.runExclusive(path, async () => {
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      await writeFile(path, withConsolidatedUntil(source, time), 'utf8');
    });
  }

  async listDomains(scopeRoot: string): Promise<{ slug: string; hasOverview: boolean }[]> {
    const root = join(memoryRoot(scopeRoot), DOTAGENTS_LAYOUT.domainsDir);
    const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
    const domains: { slug: string; hasOverview: boolean }[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const hasOverview = await readFile(join(root, entry.name, 'overview.md'), 'utf8')
        .then(() => true)
        .catch(() => false);
      domains.push({ slug: entry.name, hasOverview });
    }
    return domains.sort((a, b) => a.slug.localeCompare(b.slug));
  }

  async updateWorkHistory(scopeRoot: string, maxBytes: number, entry: string): Promise<{ path: string; bytes: number }> {
    const path = join(scopeRoot, DOTAGENTS_LAYOUT.memoryWorkHistoryFile);
    return this.mutex.runExclusive(path, async () => {
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      const next = rotateHistory(source, maxBytes, entry);
      await mkdir(join(path, '..'), { recursive: true });
      await writeFile(path, next, 'utf8');
      return { path, bytes: Buffer.byteLength(next, 'utf8') };
    });
  }

  async readWorkArtifacts(scopeRoot: string, slug: string): Promise<{ investigation: boolean; direction: boolean; tasks: boolean }> {
    const directory = join(scopeRoot, DOTAGENTS_LAYOUT.memoryWorkDir, slug);
    const exists = (name: string) =>
      readFile(join(directory, name), 'utf8')
        .then((content) => content.trim().length > 0)
        .catch(() => false);
    return {
      investigation: await exists('investigation.md'),
      direction: await exists('direction.md'),
      tasks: await exists('tasks.md'),
    };
  }
}
