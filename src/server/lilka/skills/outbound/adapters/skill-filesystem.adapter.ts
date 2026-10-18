import { AsyncLocalStorage } from 'node:async_hooks';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type SkillDirectoryChange, SkillFilesystemContract } from '../../domain/contracts/skill-filesystem.contract';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';
import { resolveSkillStorageRoot } from '../../domain/services/skill-storage-root';

@Injectable()
export class SkillFilesystemAdapter implements SkillFilesystemContract {
  private static readonly pendingChanges = new Map<string, Promise<unknown>>();
  private static readonly changeOwner = new AsyncLocalStorage<{ root: string; active: boolean }>();
  private readonly skillsDir = resolveSkillStorageRoot();

  constructor(
    @InjectPinoLogger(SkillFilesystemAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async syncSkillToFilesystem(skillName: string, files: { path: string; content: string }[], options?: { reuseIdentical?: boolean }): Promise<void> {
    await this.changeSkillDirectory({ previousName: skillName, nextName: skillName, files, reuseIdentical: options?.reuseIdentical }, async () => undefined);
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    await this.changeSkillDirectory({ previousName: skillName, files: [] }, async () => undefined);
  }

  /** Keep the old directory available until the caller's database commit succeeds. */
  async changeSkillDirectory<T>(change: SkillDirectoryChange, commit: () => Promise<T>): Promise<T> {
    const key = path.resolve(this.skillsDir);
    const owner = SkillFilesystemAdapter.changeOwner.getStore();
    // A snapshot stages multiple directories around one database commit. Nested
    // changes belong to that same transaction; requeueing would wait on itself.
    if (owner?.active && owner.root === key) return this.changeDirectoryUnlocked(change, commit);
    const queue = SkillFilesystemAdapter.pendingChanges;
    const pending = (queue.get(key) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        const token = { root: key, active: true };
        return SkillFilesystemAdapter.changeOwner.run(token, async () => {
          try {
            return await this.changeDirectoryUnlocked(change, commit);
          } finally {
            // Detached async callbacks must reacquire the queue after the owner exits.
            token.active = false;
          }
        });
      });
    queue.set(key, pending);
    return pending.finally(() => {
      if (queue.get(key) === pending) queue.delete(key);
    });
  }

  private async changeDirectoryUnlocked<T>(change: SkillDirectoryChange, commit: () => Promise<T>): Promise<T> {
    if (change.previousName) this.assertSkillName(change.previousName);
    if (change.nextName) this.assertSkillName(change.nextName);
    if (!change.previousName && !change.nextName) throw new Error('A skill directory is required');
    const files = change.files.filter((file) => !SkillFilePathPolicy.isSystemFilePath(file.path));
    for (const file of files) SkillFilePathPolicy.assertSkillFilePath(file.path);
    const base = await this.getResolvedSkillsDir();
    const previous = change.previousName ? this.validateRelativePath(base, change.previousName) : null;
    const next = change.nextName ? this.validateRelativePath(base, change.nextName) : null;
    for (const destination of [previous, next]) if (destination) await this.assertNoSymlink(base, destination);
    if (next && (await this.exists(next))) {
      if (change.reuseIdentical) {
        const existing = await this.readSkillDirectory(next);
        const expected = new Map(files.map((file) => [file.path, file.content]));
        if (existing.length === files.length && existing.every((file) => expected.get(file.path) === file.content)) return commit();
      }
      if (next !== previous) throw new Error('Já existe um diretório para a skill de destino');
    }
    const temporary = await fs.promises.mkdtemp(path.join(base, '.lilka-skill-'));
    const staged = path.join(temporary, 'next');
    const backup = path.join(temporary, 'previous');
    let backedUp = false;
    let published = false;
    let committed = false;
    try {
      if (next) {
        await fs.promises.mkdir(staged);
        for (const file of files) {
          const target = this.validateRelativePath(staged, file.path);
          await fs.promises.mkdir(path.dirname(target), { recursive: true });
          await fs.promises.writeFile(target, file.content, 'utf8');
        }
        await fs.promises.mkdir(path.dirname(next), { recursive: true });
      }
      if (previous && (await this.exists(previous))) {
        await fs.promises.rename(previous, backup);
        backedUp = true;
      }
      if (next) {
        await fs.promises.rename(staged, next);
        published = true;
      }
      const result = await commit();
      committed = true;
      return result;
    } catch (error) {
      try {
        if (published && next) await fs.promises.rm(next, { recursive: true, force: true });
        if (backedUp && previous) {
          await fs.promises.rename(backup, previous);
          backedUp = false;
        }
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], `Skill recovery required; preserved backup: ${backup}`);
      }
      throw error;
    } finally {
      // A failed cleanup must not turn an already committed change into a reported failure.
      if (committed || !backedUp) {
        await fs.promises
          .rm(temporary, { recursive: true, force: true })
          .catch((error) => this.logger.warn(`Skill temporary cleanup pending: ${temporary}: ${String(error)}`));
      }
    }
  }

  private async exists(target: string): Promise<boolean> {
    try {
      await fs.promises.lstat(target);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private async assertNoSymlink(base: string, target: string): Promise<void> {
    let current = base;
    for (const part of path.relative(base, target).split(path.sep)) {
      current = path.join(current, part);
      try {
        if ((await fs.promises.lstat(current)).isSymbolicLink()) throw new Error('Skill directory cannot contain symbolic links');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
    }
  }

  private assertSkillName(name: string): void {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (!name.trim() || path.isAbsolute(name) || /[\\\x00-\x1f]/.test(name) || name.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid skill name: expected a relative path within the skills directory');
    }
  }

  private async getResolvedSkillsDir(): Promise<string> {
    try {
      const stats = await fs.promises.lstat(this.skillsDir);
      if (stats.isSymbolicLink()) {
        const target = await fs.promises.readlink(this.skillsDir);
        const absoluteTarget = path.resolve(path.dirname(this.skillsDir), target);
        await fs.promises.mkdir(absoluteTarget, { recursive: true });
        return absoluteTarget;
      }
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        await fs.promises.mkdir(this.skillsDir, { recursive: true });
      } else {
        throw err;
      }
    }
    return this.skillsDir;
  }

  async readSkillDirectory(dirPath: string): Promise<{ path: string; content: string }[]> {
    this.logger.debug(`input=dirPath="${dirPath}"`);
    const files: { path: string; content: string }[] = [];
    await this.walkDirectory(dirPath, dirPath, files);
    this.logger.debug(`completed`);
    return files;
  }

  private validateRelativePath(basePath: string, relativePath: string): string {
    const resolved = path.resolve(basePath, relativePath);
    const rel = path.relative(basePath, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Invalid file path: ${relativePath}`);
    }
    return resolved;
  }

  private async walkDirectory(basePath: string, currentPath: string, files: { path: string; content: string }[]): Promise<void> {
    const entries = await fs.promises.readdir(currentPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        const relativePath = path.relative(basePath, fullPath);
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        await this.walkDirectory(basePath, fullPath, files);
      } else {
        if (entry.isSymbolicLink()) throw new Error('Skill files cannot be symbolic links');
        const relativePath = path.relative(basePath, fullPath);
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        const content = await fs.promises.readFile(fullPath, 'utf-8');
        files.push({ path: relativePath, content });
      }
    }
  }
}
