import { createHash } from 'node:crypto';
import { constants, cp, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';
import { SKIP_DIR_NAMES } from '@/server/shared/helpers/git-workspace.helper';

export type TigManifestEntry = { path: string; type: 'file' | 'symlink'; mode: number; hash: string; linkTarget?: string };
export type TigManifest = { version: 1; treeHash: string; entries: TigManifestEntry[] };
export type TigManifestMergeResult = { manifest: TigManifest | null; conflicts: string[] };

@Injectable()
export class TigManifestDriverService {
  constructor(private readonly layout: TigWorkspaceLayoutService) {}

  async capture(root: string, excludedRelativePaths: string[] = []): Promise<TigManifest> {
    const base = resolve(root);
    const excluded = excludedRelativePaths.map((path) => this.normalize(path));
    const entries: TigManifestEntry[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const item of await readdir(directory, { withFileTypes: true })) {
        const absolute = join(directory, item.name);
        const path = this.normalize(relative(base, absolute));
        if (!path || this.excluded(path, excluded) || SKIP_DIR_NAMES.has(item.name) || ['.git', '.lilka', '.lilka-workspace.json', '.lilka-workspace-files.json', '.lilka-tig-git-token'].includes(item.name)) continue;
        const stat = await lstat(absolute);
        if (stat.isSymbolicLink()) {
          const linkTarget = await readlink(absolute);
          const bytes = Buffer.from(linkTarget);
          entries.push({ path, type: 'symlink', mode: stat.mode & 0o777, hash: await this.putBlob(bytes), linkTarget });
        } else if (stat.isDirectory()) {
          await visit(absolute);
        } else if (stat.isFile()) {
          const bytes = await readFile(absolute);
          entries.push({ path, type: 'file', mode: stat.mode & 0o777, hash: await this.putBlob(bytes) });
        }
      }
    };
    await visit(base);
    return this.storeManifest(entries);
  }

  async materialize(manifest: TigManifest, target: string): Promise<void> {
    const parent = dirname(resolve(target));
    await mkdir(parent, { recursive: true });
    const temporary = await mkdtemp(join(parent, '.tig-materialize-'));
    try {
      for (const entry of manifest.entries) {
        const destination = this.safeJoin(temporary, entry.path);
        await mkdir(dirname(destination), { recursive: true });
        if (entry.type === 'symlink') await symlink(entry.linkTarget ?? (await this.getBlob(entry.hash)).toString(), destination);
        else {
          await writeFile(destination, await this.getBlob(entry.hash), { mode: entry.mode });
        }
      }
      const old = `${target}.tig-old-${process.pid}-${Date.now()}`;
      try { await rename(target, old); } catch { /* first materialization */ }
      await rename(temporary, target);
      await rm(old, { recursive: true, force: true });
    } catch (error) {
      await rm(temporary, { recursive: true, force: true });
      throw error;
    }
  }

  async apply(manifest: TigManifest, target: string, previous?: TigManifest): Promise<void> {
    const root = resolve(target);
    await mkdir(root, { recursive: true });
    const nextPaths = new Set(manifest.entries.map((entry) => entry.path));
    for (const entry of previous?.entries ?? []) if (!nextPaths.has(entry.path)) await rm(this.safeJoin(root, entry.path), { recursive: true, force: true });
    for (const entry of manifest.entries) {
      const destination = this.safeJoin(root, entry.path);
      await mkdir(dirname(destination), { recursive: true });
      await rm(destination, { recursive: true, force: true });
      if (entry.type === 'symlink') await symlink(entry.linkTarget ?? (await this.getBlob(entry.hash)).toString(), destination);
      else await writeFile(destination, await this.getBlob(entry.hash), { mode: entry.mode });
    }
  }

  changedPaths(from: TigManifest, to: TigManifest): string[] {
    const before = new Map(from.entries.map((entry) => [entry.path, entry]));
    const after = new Map(to.entries.map((entry) => [entry.path, entry]));
    return [...new Set([...before.keys(), ...after.keys()])].filter((path) => !this.same(before.get(path), after.get(path))).sort();
  }

  async merge(base: TigManifest, current: TigManifest, incoming: TigManifest): Promise<TigManifestMergeResult> {
    const maps = [base, current, incoming].map((manifest) => new Map(manifest.entries.map((entry) => [entry.path, entry])));
    const paths = [...new Set([...maps[0].keys(), ...maps[1].keys(), ...maps[2].keys()])].sort();
    const merged: TigManifestEntry[] = [];
    const conflicts: string[] = [];
    for (const path of paths) {
      const [ancestor, ours, theirs] = maps.map((map) => map.get(path));
      if (this.same(ours, theirs)) { if (ours) merged.push(ours); continue; }
      if (this.same(ancestor, ours)) { if (theirs) merged.push(theirs); continue; }
      if (this.same(ancestor, theirs)) { if (ours) merged.push(ours); continue; }
      if (ancestor?.type === 'file' && ours?.type === 'file' && theirs?.type === 'file') {
        const text = await this.mergeText(ancestor.hash, ours.hash, theirs.hash);
        if (text) {
          merged.push({ ...ours, hash: await this.putBlob(text) });
          continue;
        }
      }
      conflicts.push(path);
    }
    return conflicts.length ? { manifest: null, conflicts } : { manifest: await this.storeManifest(merged), conflicts: [] };
  }

  async readManifest(treeHash: string): Promise<TigManifest> {
    return JSON.parse(await readFile(this.manifestPath(treeHash), 'utf8')) as TigManifest;
  }

  private async mergeText(baseHash: string, oursHash: string, theirsHash: string): Promise<Buffer | null> {
    const values = await Promise.all([baseHash, oursHash, theirsHash].map((hash) => this.getBlob(hash)));
    if (values.some((value) => value.includes(0))) return null;
    const directory = await mkdtemp(join(tmpdir(), 'lilka-tig-merge-'));
    try {
      const [ours, base, theirs] = ['ours', 'base', 'theirs'].map((name) => join(directory, name));
      await Promise.all([writeFile(base, values[0]), writeFile(ours, values[1]), writeFile(theirs, values[2])]);
      const result = await ExecHelper.execFile('git', ['merge-file', '-p', ours, base, theirs], { cwd: directory, timeout: 10_000 });
      return result.exitCode === 0 ? Buffer.from(result.stdout) : null;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async storeManifest(entries: TigManifestEntry[]): Promise<TigManifest> {
    entries.sort((a, b) => a.path.localeCompare(b.path));
    const canonical = JSON.stringify({ version: 1, entries });
    const treeHash = this.hash(Buffer.from(canonical));
    const manifest = { version: 1 as const, treeHash, entries };
    const path = this.manifestPath(treeHash);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(manifest));
    return manifest;
  }

  private async putBlob(bytes: Buffer): Promise<string> {
    const hash = this.hash(bytes);
    const path = this.blobPath(hash);
    await mkdir(dirname(path), { recursive: true });
    try { await writeFile(path, bytes, { flag: 'wx' }); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    return hash;
  }

  private getBlob(hash: string) { return readFile(this.blobPath(hash)); }
  private blobPath(hash: string) { return join(this.layout.storageRoot(), 'objects', hash.slice(0, 2), hash.slice(2)); }
  private manifestPath(hash: string) { return join(this.layout.storageRoot(), 'manifests', `${hash}.json`); }
  private hash(bytes: Buffer) { return createHash('sha256').update(bytes).digest('hex'); }
  private same(a?: TigManifestEntry, b?: TigManifestEntry) { return !a && !b || Boolean(a && b && a.type === b.type && a.mode === b.mode && a.hash === b.hash && a.linkTarget === b.linkTarget); }
  private normalize(path: string) { return path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, ''); }
  private excluded(path: string, roots: string[]) { return roots.some((root) => path === root || path.startsWith(`${root}/`)); }
  private safeJoin(root: string, path: string) {
    const target = resolve(root, path);
    if (target !== root && !target.startsWith(`${root}${sep}`)) throw new Error(`TIG manifest path escapes its root: ${path}`);
    return target;
  }
}
