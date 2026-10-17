import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';
import { resolveLilkaDataDirectory } from '../../../shared/helpers/lilka-data-directory';

const MAX_FILES = 5_000;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

@Injectable()
export class NativePluginStorageService {
  private readonly root = process.env.LILKA_PLUGIN_STORAGE_PATH
    ? path.resolve(process.env.LILKA_PLUGIN_STORAGE_PATH)
    : path.join(resolveLilkaDataDirectory(), 'plugins');

  async stage(sourcePath: string): Promise<{ root: string; cleanup: () => Promise<void> }> {
    const source = path.resolve(sourcePath);
    const stat = await fs.stat(source);
    const temporary = path.join(this.root, '.staging', randomUUID());
    await fs.mkdir(temporary, { recursive: true });
    try {
      if (stat.isDirectory()) await this.copyDirectory(source, temporary);
      else if (stat.isFile() && source.toLowerCase().endsWith('.zip')) await this.extractZip(source, temporary);
      else throw new Error('Plugin source must be a directory or .zip file');
      return { root: await this.unwrapSingleDirectory(temporary), cleanup: () => fs.rm(temporary, { recursive: true, force: true }) };
    } catch (error) {
      await fs.rm(temporary, { recursive: true, force: true });
      throw error;
    }
  }

  async digest(root: string): Promise<string> {
    const files = await this.listFiles(root);
    const hash = createHash('sha256');
    for (const relative of files) {
      hash.update(relative.replaceAll(path.sep, '/'));
      hash.update('\0');
      await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(path.join(root, relative));
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', resolve);
      });
      hash.update('\0');
    }
    return hash.digest('hex');
  }

  async commit(stagedRoot: string, digest: string): Promise<string> {
    const destination = path.join(this.root, 'objects', digest.slice(0, 2), digest);
    try {
      await fs.access(destination);
      return destination;
    } catch {
      /* create below */
    }
    await fs.mkdir(path.dirname(destination), { recursive: true });
    const pending = `${destination}.${randomUUID()}.tmp`;
    await fs.cp(stagedRoot, pending, { recursive: true, errorOnExist: true });
    try {
      await fs.rename(pending, destination);
    } catch (error) {
      await fs.rm(pending, { recursive: true, force: true });
      try {
        await fs.access(destination);
      } catch {
        throw error;
      }
    }
    return destination;
  }

  private async copyDirectory(source: string, destination: string): Promise<void> {
    const sourceRoot = path.resolve(source);
    let count = 0;
    let total = 0;
    const walk = async (current: string, target: string) => {
      await fs.mkdir(target, { recursive: true });
      for (const entry of await fs.readdir(current, { withFileTypes: true })) {
        if (entry.name.toLowerCase() === '.git') continue;
        const from = path.join(current, entry.name);
        const to = path.join(target, entry.name);
        if (entry.isSymbolicLink()) {
          const resolved = await this.resolveContainedSymlink(sourceRoot, from);
          const resolvedStat = await fs.stat(resolved);
          if (resolvedStat.isDirectory()) await walk(resolved, to);
          else if (resolvedStat.isFile()) {
            count += 1;
            total += resolvedStat.size;
            this.assertLimits(count, resolvedStat.size, total);
            await fs.copyFile(resolved, to);
          }
          continue;
        }
        if (entry.isDirectory()) await walk(from, to);
        else if (entry.isFile()) {
          const stat = await fs.stat(from);
          count += 1;
          total += stat.size;
          this.assertLimits(count, stat.size, total);
          await fs.copyFile(from, to);
        }
      }
    };
    await walk(sourceRoot, destination);
  }

  private async resolveContainedSymlink(sourceRoot: string, linkPath: string): Promise<string> {
    const resolved = path.resolve(path.dirname(linkPath), await fs.readlink(linkPath));
    const canonicalRoot = path.resolve(sourceRoot);
    if (resolved !== canonicalRoot && !resolved.startsWith(`${canonicalRoot}${path.sep}`)) {
      throw new Error(`Plugin symlink escapes root: ${path.basename(linkPath)}`);
    }
    return resolved;
  }

  private async extractZip(source: string, destination: string): Promise<void> {
    const JSZip = await loadJsZip();
    const archive = await JSZip.loadAsync(await fs.readFile(source), { checkCRC32: true });
    let count = 0;
    let total = 0;
    for (const [name, entry] of Object.entries(archive.files)) {
      const normalized = path.posix.normalize(name);
      if (normalized.startsWith('../') || normalized.startsWith('/') || normalized.includes('/../'))
        throw new Error(`Archive path escapes plugin root: ${name}`);
      if (normalized.split('/').some((segment) => segment.toLowerCase() === '.git')) continue;
      if (entry.dir) continue;
      const content = await entry.async('nodebuffer');
      count += 1;
      total += content.byteLength;
      this.assertLimits(count, content.byteLength, total);
      const output = path.resolve(destination, normalized);
      if (!output.startsWith(`${path.resolve(destination)}${path.sep}`)) throw new Error(`Archive path escapes plugin root: ${name}`);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.writeFile(output, content, { flag: 'wx' });
    }
  }

  private assertLimits(count: number, fileBytes: number, totalBytes: number) {
    if (count > MAX_FILES) throw new Error(`Plugin exceeds ${MAX_FILES} files`);
    if (fileBytes > MAX_FILE_BYTES) throw new Error(`Plugin file exceeds ${MAX_FILE_BYTES} bytes`);
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error(`Plugin exceeds ${MAX_TOTAL_BYTES} extracted bytes`);
  }

  private async listFiles(root: string): Promise<string[]> {
    const output: string[] = [];
    const walk = async (relative: string) => {
      for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
        if (entry.name.toLowerCase() === '.git') continue;
        const child = path.join(relative, entry.name);
        if (entry.isSymbolicLink()) throw new Error(`Plugin symlinks are not allowed: ${child}`);
        if (entry.isDirectory()) await walk(child);
        else if (entry.isFile()) output.push(child);
      }
    };
    await walk('');
    return output.sort((a, b) => a.localeCompare(b));
  }

  private async unwrapSingleDirectory(root: string): Promise<string> {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const only = entries[0];
    return entries.length === 1 && only.isDirectory() && !['.codex-plugin', '.claude-plugin'].includes(only.name) ? path.join(root, only.name) : root;
  }
}
