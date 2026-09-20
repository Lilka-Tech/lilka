import { randomUUID } from 'node:crypto';
import { constants, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';

const DEFAULT_MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

function normalizeRelativePath(path: string): string {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '');
  if (!normalized || normalized.includes('\0') || isAbsolute(normalized) || normalized.split('/').some((part) => part === '..' || part === ''))
    throw new Error(`Unsafe portable path: ${path}`);
  return normalized;
}

@Injectable()
export class PortableFilesystem {
  private root(path: string): string {
    const absolute = resolve(path);
    if (dirname(absolute) === absolute) throw new Error('Filesystem root is not a valid portable boundary');
    return absolute;
  }

  private target(root: string, relativePath: string): string {
    const boundary = this.root(root);
    const target = resolve(boundary, normalizeRelativePath(relativePath));
    if (!target.startsWith(`${boundary}${sep}`)) throw new Error(`Portable path escapes its boundary: ${relativePath}`);
    return target;
  }

  async ensureRoot(root: string): Promise<void> {
    const boundary = this.root(root);
    const before = await lstat(boundary).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (before?.isSymbolicLink()) throw new Error('The portable root cannot be a symbolic link');
    await mkdir(boundary, { recursive: true, mode: 0o700 });
    const after = await lstat(boundary);
    if (!after.isDirectory() || after.isSymbolicLink()) throw new Error('The portable root must be a real directory');
  }

  async assertConfined(root: string, relativePath: string, options: { allowMissingLeaf?: boolean } = {}): Promise<string> {
    const boundary = this.root(root);
    const target = this.target(boundary, relativePath);
    const canonicalBoundary = await realpath(boundary);
    let cursor = boundary;
    const parts = relative(boundary, target).split(sep);
    const seen = new Set<string>([canonicalBoundary]);
    for (const [index, part] of parts.entries()) {
      cursor = join(cursor, part);
      const metadata = await lstat(cursor).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT' && options.allowMissingLeaf) return null;
        throw error;
      });
      if (!metadata) break;
      if (metadata.isSymbolicLink()) {
        const canonical = await realpath(cursor);
        const rel = relative(canonicalBoundary, canonical);
        if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Symlink escapes portable root: ${relativePath}`);
        if (seen.has(canonical)) throw new Error(`Cyclic or duplicate symlink path: ${relativePath}`);
        seen.add(canonical);
      }
      if (index < parts.length - 1 && !metadata.isDirectory() && !metadata.isSymbolicLink())
        throw new Error(`Portable path changes type before its leaf: ${relativePath}`);
    }
    return target;
  }

  async readText(root: string, relativePath: string, maxBytes = DEFAULT_MAX_DOCUMENT_BYTES): Promise<string> {
    const target = await this.assertConfined(root, relativePath);
    const metadata = await stat(target);
    if (!metadata.isFile()) throw new Error(`Portable document is not a file: ${relativePath}`);
    if (metadata.size > maxBytes) throw new Error(`Portable document exceeds ${maxBytes} bytes: ${relativePath}`);
    const bytes = await readFile(target);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error(`Portable document contains NUL bytes: ${relativePath}`);
    return text;
  }

  async writeTextAtomic(root: string, relativePath: string, content: string, options: { expectedText?: string | null } = {}): Promise<void> {
    if (content.includes('\0')) throw new Error(`Portable document contains NUL bytes: ${relativePath}`);
    await this.ensureRoot(root);
    const target = await this.assertConfined(root, relativePath, { allowMissingLeaf: true });
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await this.assertConfined(root, relativePath, { allowMissingLeaf: true });
    const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
    const handle = await open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    try {
      try {
        await handle.writeFile(content, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (options.expectedText !== undefined) {
        // Recheck after staging, immediately before publication. Cooperating
        // Lilka writers also hold the root lock; this catches external edits
        // made during reconciliation without overwriting their new document.
        const current = await this.readText(root, relativePath).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (current !== options.expectedText) throw new Error(`Portable document changed during publication: ${relativePath}`);
      }
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async appendText(root: string, relativePath: string, content: string): Promise<void> {
    if (content.includes('\0')) throw new Error(`Portable journal contains NUL bytes: ${relativePath}`);
    await this.ensureRoot(root);
    const target = await this.assertConfined(root, relativePath, { allowMissingLeaf: true });
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const handle = await open(target, constants.O_CREAT | constants.O_APPEND | constants.O_WRONLY, 0o600);
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  async rename(root: string, from: string, to: string): Promise<void> {
    const source = await this.assertConfined(root, from);
    const target = await this.assertConfined(root, to, { allowMissingLeaf: true });
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await rename(source, target);
  }

  async remove(root: string, relativePath: string): Promise<void> {
    const target = await this.assertConfined(root, relativePath);
    await rm(target, { recursive: true, force: true });
  }

  async stat(root: string, relativePath: string) {
    return stat(await this.assertConfined(root, relativePath));
  }

  async list(root: string, relativeDirectory: string): Promise<string[]> {
    const boundary = this.root(root);
    const start = await this.assertConfined(boundary, relativeDirectory);
    const output: string[] = [];
    const canonical = new Set<string>();
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const absolute = join(directory, entry.name);
        const relativePath = relative(boundary, absolute).replaceAll('\\', '/');
        await this.assertConfined(boundary, relativePath);
        const resolved = await realpath(absolute);
        if (canonical.has(resolved)) continue;
        canonical.add(resolved);
        if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile() || entry.isSymbolicLink()) output.push(relativePath);
      }
    };
    await visit(start);
    return output.sort();
  }
}
