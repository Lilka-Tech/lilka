import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { observeSkillFilesystem } from '@/server/shared/helpers/skill-startup-observability';
import { type SkillDirectoryChange, SkillFilesystemContract } from '../../domain/contracts/skill-filesystem.contract';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';
import { resolveSkillStorageRoot } from '../../domain/services/skill-storage-root';
import { cleanupOwnedSkillStages, createOwnedSkillStage } from './skill-staging-ownership';

@Injectable()
export class SkillFilesystemAdapter implements SkillFilesystemContract {
  private static readonly pendingChanges = new Map<string, Promise<unknown>>();
  private static readonly changeOwner = new AsyncLocalStorage<{ root: string; active: boolean }>();
  private readonly skillsDir = resolveSkillStorageRoot();
  private stagingCleanupRoot?: string;

  constructor(
    @InjectPinoLogger(SkillFilesystemAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async syncSkillToFilesystem(
    skillName: string,
    files: { path: string; content: string }[],
    options?: { reuseIdentical?: boolean; sourceRevision?: string },
  ): Promise<void> {
    await this.changeSkillDirectory(
      { previousName: skillName, nextName: skillName, files, reuseIdentical: options?.reuseIdentical, sourceRevision: options?.sourceRevision },
      async () => undefined,
    );
  }

  async removeSkillDirectory(skillName: string): Promise<void> {
    await this.changeSkillDirectory({ previousName: skillName, files: [] }, async () => undefined);
  }

  /** Keep the old directory available until the caller's database commit succeeds. */
  async changeSkillDirectory<T>(change: SkillDirectoryChange, commit: () => Promise<T>): Promise<T> {
    return this.withFilesystemOwner(async () => {
      await this.cleanupStagingOnce();
      return this.changeDirectoryUnlocked(change, commit);
    });
  }

  private async cleanupStagingOnce() {
    const root = await fs.promises.realpath(await this.getResolvedSkillsDir());
    if (this.stagingCleanupRoot === root) return;
    this.stagingCleanupRoot = root;
    const report = await cleanupOwnedSkillStages(root);
    if (report.removed || report.skipped || report.status !== 'completed') this.logger.info({ event: 'skill-staging-cleanup', ...report });
  }

  private async withFilesystemOwner<T>(work: () => Promise<T>): Promise<T> {
    const key = path.resolve(this.skillsDir);
    const owner = SkillFilesystemAdapter.changeOwner.getStore();
    // A snapshot stages multiple directories around one database commit. Nested
    // changes belong to that same transaction; requeueing would wait on itself.
    if (owner?.active && owner.root === key) return work();
    const queue = SkillFilesystemAdapter.pendingChanges;
    const pending = (queue.get(key) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        const token = { root: key, active: true };
        return SkillFilesystemAdapter.changeOwner.run(token, async () => {
          try {
            return await work();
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
        if (await this.reuseMaterialization(next, files)) {
          const result = await commit();
          if (change.sourceRevision) await this.recordMaterialization(next, files, change.sourceRevision);
          return result;
        }
        const existing = await this.readSkillDirectory(next);
        const expected = new Map(files.map((file) => [file.path, file.content]));
        if (existing.length === files.length && existing.every((file) => expected.get(file.path) === file.content)) {
          const result = await commit();
          await this.recordMaterialization(next, files, change.sourceRevision);
          return result;
        }
      }
      if (next !== previous && !change.overwriteExisting) throw new Error('Já existe um diretório para a skill de destino');
    }
    const temporary = await createOwnedSkillStage(base);
    const staged = path.join(temporary, 'next');
    const backup = path.join(temporary, 'previous');
    const backupTarget = previous ?? (change.overwriteExisting ? next : null);
    let backedUp = false;
    let published = false;
    let committed = false;
    try {
      if (next) {
        await fs.promises.mkdir(staged);
        for (const file of files) {
          const target = this.validateRelativePath(staged, file.path);
          await fs.promises.mkdir(path.dirname(target), { recursive: true });
          await observeSkillFilesystem('content-write', () => fs.promises.writeFile(target, file.content, 'utf8'), file.content);
        }
        await fs.promises.mkdir(path.dirname(next), { recursive: true });
      }
      if (backupTarget && (await this.exists(backupTarget))) {
        await fs.promises.rename(backupTarget, backup);
        backedUp = true;
      }
      if (next) {
        await fs.promises.rename(staged, next);
        published = true;
      }
      const result = await commit();
      committed = true;
      if (next) await this.recordMaterialization(next, files, change.sourceRevision);
      if (previous && previous !== next) await fs.promises.rm(this.materializationPath(previous), { force: true }).catch(() => undefined);
      return result;
    } catch (error) {
      try {
        if (published && next) await fs.promises.rm(next, { recursive: true, force: true });
        if (backedUp && backupTarget) {
          await fs.promises.rename(backup, backupTarget);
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

  private materializationPath(directory: string): string {
    return path.join(resolveLilkaDataDirectory(), 'skill-materialization-cache', `${createHash('sha256').update(directory).digest('hex')}.json`);
  }

  private materializationRevision(files: { path: string; content: string }[]): string {
    return createHash('sha256')
      .update(JSON.stringify([...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))))
      .digest('hex');
  }

  private async materializationStats(directory: string): Promise<string> {
    const entries: Array<{ path: string; size: string; ctime: string; mtime: string; inode: string }> = [];
    const visit = async (relative: string) => {
      const current = relative ? path.join(directory, relative) : directory;
      const root = await observeSkillFilesystem('metadata', () => fs.promises.lstat(current));
      if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('Skill directory cannot be a symbolic link');
      for (const item of await observeSkillFilesystem('metadata', () => fs.promises.readdir(current, { withFileTypes: true }))) {
        const relativePath = relative ? `${relative}/${item.name}` : item.name;
        if (SkillFilePathPolicy.isSystemFilePath(relativePath)) continue;
        if (item.isSymbolicLink()) throw new Error('Skill files cannot be symbolic links');
        if (item.isDirectory()) await visit(relativePath);
        else {
          const stat = await observeSkillFilesystem('metadata', () => fs.promises.lstat(path.join(directory, relativePath), { bigint: true }));
          if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Skill entry must be a regular file');
          entries.push({ path: relativePath, size: String(stat.size), ctime: String(stat.ctimeNs), mtime: String(stat.mtimeNs), inode: String(stat.ino) });
        }
      }
    };
    await visit('');
    return JSON.stringify(entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
  }

  async hasCurrentRevision(skillName: string, sourceRevision: string): Promise<boolean> {
    try {
      await this.withFilesystemOwner(() => this.cleanupStagingOnce());
      this.assertSkillName(skillName);
      const base = await this.getResolvedSkillsDir();
      const directory = this.validateRelativePath(base, skillName);
      await this.assertNoSymlink(base, directory);
      const cache = this.materializationPath(directory);
      if (
        (await observeSkillFilesystem('metadata', () => fs.promises.lstat(path.dirname(cache)))).isSymbolicLink() ||
        (await observeSkillFilesystem('metadata', () => fs.promises.lstat(cache))).isSymbolicLink()
      )
        return false;
      const state = JSON.parse(await observeSkillFilesystem('cache-read', () => fs.promises.readFile(cache, 'utf8')));
      return state.version === 1 && state.sourceRevision === sourceRevision && state.stats === (await this.materializationStats(directory));
    } catch {
      return false;
    }
  }

  private async reuseMaterialization(directory: string, files: { path: string; content: string }[]): Promise<boolean> {
    try {
      const cache = this.materializationPath(directory);
      if (
        (await observeSkillFilesystem('metadata', () => fs.promises.lstat(path.dirname(cache)))).isSymbolicLink() ||
        (await observeSkillFilesystem('metadata', () => fs.promises.lstat(cache))).isSymbolicLink()
      )
        return false;
      const state = JSON.parse(await observeSkillFilesystem('cache-read', () => fs.promises.readFile(cache, 'utf8')));
      if (state.version !== 1 || state.revision !== this.materializationRevision(files)) return false;
      return state.stats === (await this.materializationStats(directory));
    } catch {
      return false;
    }
  }

  private async recordMaterialization(
    directory: string,
    files: { path: string; content: string }[],
    sourceRevision?: string | (() => Promise<string | undefined>),
  ): Promise<void> {
    // A cache failure cannot change an already committed filesystem/database result.
    const cache = this.materializationPath(directory);
    let temporary: string | undefined;
    try {
      // Resolve only after commit and inside this best-effort cache boundary.
      // A failed lookup must never roll back a filesystem publication whose DB committed.
      const resolvedRevision = typeof sourceRevision === 'function' ? await sourceRevision() : sourceRevision;
      const before = await this.materializationStats(directory);
      const existing = await this.readSkillDirectory(directory);
      const expected = new Map(files.map((file) => [file.path, file.content]));
      if (existing.length !== files.length || !existing.every((file) => expected.get(file.path) === file.content)) return;
      const stats = await this.materializationStats(directory);
      if (before !== stats) return;
      await fs.promises.mkdir(path.dirname(cache), { recursive: true });
      if ((await observeSkillFilesystem('metadata', () => fs.promises.lstat(path.dirname(cache)))).isSymbolicLink()) return;
      temporary = `${cache}.${randomUUID()}.tmp`;
      await observeSkillFilesystem('cache-write', () =>
        fs.promises.writeFile(
          temporary!,
          JSON.stringify({ version: 1, revision: this.materializationRevision(files), sourceRevision: resolvedRevision, stats }),
          { flag: 'wx', mode: 0o600 },
        ),
      );
      await fs.promises.rename(temporary, cache);
    } catch {
      this.logger.warn('Skill materialization cache unavailable; next sync will verify the full package');
    } finally {
      if (temporary) await fs.promises.rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  private async exists(target: string): Promise<boolean> {
    try {
      await observeSkillFilesystem('metadata', () => fs.promises.lstat(target));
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
        if ((await observeSkillFilesystem('metadata', () => fs.promises.lstat(current))).isSymbolicLink())
          throw new Error('Skill directory cannot contain symbolic links');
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
      const stats = await observeSkillFilesystem('metadata', () => fs.promises.lstat(this.skillsDir));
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
    const entries = await observeSkillFilesystem('metadata', () => fs.promises.readdir(currentPath, { withFileTypes: true }));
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
        const content = await observeSkillFilesystem('content-read', () => fs.promises.readFile(fullPath, 'utf-8'));
        files.push({ path: relativePath, content });
      }
    }
  }
}
