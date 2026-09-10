import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';

const SECRET_PATTERN = /(?:api[_-]?key|access[_-]?token|secret|password|authorization|bearer|private[_-]?key|client[_-]?secret)\s*(?:=|:)/i;
const CREDENTIAL_FIELD_PATTERN = /^(?:api[_-]?key|access[_-]?token|secret|password|authorization|private[_-]?key|client[_-]?secret)$/i;
const CREDENTIAL_URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+:[^/@\s]+@/i;

@Injectable()
export class HarnessSecurityService {
  readonly maxDocumentBytes = 2 * 1024 * 1024;
  readonly maxEventBytes = 512 * 1024;
  /**
   * Conversation events now carry the full message history plus streamed tool
   * activity in a single mutable file, so they need more headroom than the
   * append-only per-turn events they replaced.
   */
  readonly maxConversationEventBytes = 4 * 1024 * 1024;

  assertSafeDocument(value: unknown, source = 'harness document'): void {
    this.visit(value, source, new WeakSet<object>());
  }

  assertSafeRelativePath(path: string): void {
    const normalized = path.replaceAll('\\', '/');
    if (!normalized || isAbsolute(path) || /^[A-Za-z]:[\\/]/.test(path) || normalized.split('/').includes('..')) {
      throw new Error(`Unsafe harness path: ${path}`);
    }
  }

  safeJoin(root: string, path: string): string {
    this.assertSafeRelativePath(path);
    const target = resolve(root, path);
    if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error(`Harness path escapes its root: ${path}`);
    return target;
  }

  async assertNoSymlinkEscape(root: string, target: string): Promise<void> {
    if ((await lstat(root)).isSymbolicLink()) throw new Error('The harness root cannot be a symbolic link');
    const canonicalRoot = await realpath(root);
    const relativePath = relative(root, target);
    let cursor = root;
    for (const segment of relativePath.split(sep).filter(Boolean)) {
      cursor = resolve(cursor, segment);
      try {
        const stats = await lstat(cursor);
        if (!stats.isSymbolicLink()) continue;
        const resolved = await realpath(cursor);
        if (resolved !== canonicalRoot && !resolved.startsWith(`${canonicalRoot}${sep}`)) throw new Error(`Harness symlink escapes project root: ${cursor}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
    }
  }

  private visit(value: unknown, path: string, seen: WeakSet<object>): void {
    if (typeof value === 'string') {
      if (SECRET_PATTERN.test(value) || CREDENTIAL_URL_PATTERN.test(value)) throw new Error(`Potential credential rejected at ${path}`);
      if (value.includes('\0')) throw new Error(`NUL byte rejected at ${path}`);
      return;
    }
    if (!value || typeof value !== 'object') return;
    if (seen.has(value)) throw new Error(`Cyclic value rejected at ${path}`);
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        this.visit(entry, `${path}[${index}]`, seen);
      });
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
      if (CREDENTIAL_FIELD_PATTERN.test(normalizedKey)) throw new Error(`Credential-bearing field rejected at ${path}.${key}`);
      this.visit(entry, `${path}.${key}`, seen);
    }
  }
}
