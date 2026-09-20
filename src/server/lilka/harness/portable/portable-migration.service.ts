import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ResolvedPortableRoot } from './portable-root.types';

export interface PortableMigrationMapping {
  source: string;
  destination: string;
  redacted?: boolean;
  ignored?: boolean;
  reason?: string;
}

export interface PortableMigrationPreview {
  mode: ResolvedPortableRoot['mode'];
  sourceRoot: string;
  destinationRoot: string;
  mappings: PortableMigrationMapping[];
  files: number;
  bytes: number;
  conflicts: string[];
  unsafe: string[];
  ignoredInstructions: string[];
  canMigrate: boolean;
}

export interface PortableMigrationExecution {
  status: 'migrated' | 'resumed';
  backupPath: string;
  files: number;
  bytes: number;
}

function safeRelative(path: string): boolean {
  return Boolean(path) && !isAbsolute(path) && !path.includes('\\') && !path.split('/').some((part) => part === '..' || part === '');
}

@Injectable()
export class PortableMigrationService {
  async previewLegacy(location: ResolvedPortableRoot): Promise<PortableMigrationPreview> {
    if (!location.legacyRoot) throw new Error('No legacy Harness is available for migration');
    const sourceRoot = await realpath(location.legacyRoot);
    const mappings: PortableMigrationMapping[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const absolute = join(directory, entry.name);
        const path = relative(sourceRoot, absolute).replaceAll('\\', '/');
        const metadata = await lstat(absolute);
        if (metadata.isSymbolicLink()) {
          mappings.push({ source: path, destination: `.legacy-backup/${path}`, ignored: true, reason: 'symlinks are not migrated' });
        } else if (entry.isDirectory()) await visit(absolute);
        else if (entry.isFile())
          mappings.push({
            source: path,
            destination: `.legacy-backup/${path}`,
            ignored: true,
            reason: /^(?:.*\/)?AGENTS\.md$/i.test(path)
              ? 'root and nested AGENTS.md are ignored'
              : 'resource is regenerated from the validated database snapshot',
          });
      }
    };
    await visit(sourceRoot);
    return this.preview(location, mappings);
  }

  async preview(location: ResolvedPortableRoot, mappings: PortableMigrationMapping[]): Promise<PortableMigrationPreview> {
    if (!location.legacyRoot) throw new Error('No legacy Harness is available for migration');
    const sourceRoot = await realpath(resolve(location.legacyRoot));
    const destinationRoot = resolve(await realpath(dirname(location.root)), basename(location.root));
    const conflicts: string[] = [];
    const unsafe: string[] = [];
    const ignoredInstructions: string[] = [];
    let files = 0;
    let bytes = 0;
    const destinationKeys = new Set<string>();
    for (const mapping of mappings) {
      if (!safeRelative(mapping.source) || !safeRelative(mapping.destination)) {
        unsafe.push(`${mapping.source} -> ${mapping.destination}`);
        continue;
      }
      const key = mapping.destination.toLowerCase();
      if (destinationKeys.has(key)) conflicts.push(`duplicate destination: ${mapping.destination}`);
      destinationKeys.add(key);
      const source = join(sourceRoot, mapping.source);
      const sourceStat = await stat(source).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!sourceStat?.isFile()) {
        conflicts.push(`missing source: ${mapping.source}`);
        continue;
      }
      const canonicalSource = await realpath(source);
      const rel = relative(sourceRoot, canonicalSource);
      if (rel.startsWith('..') || isAbsolute(rel)) {
        unsafe.push(`source escapes legacy root: ${mapping.source}`);
        continue;
      }
      files += 1;
      bytes += sourceStat.size;
      if (/^(?:.*\/)?AGENTS\.md$/i.test(mapping.source)) ignoredInstructions.push(mapping.source);
      if (mapping.ignored) continue;
      const destination = join(destinationRoot, mapping.destination);
      if (
        await lstat(destination)
          .then(() => true)
          .catch(() => false)
      )
        conflicts.push(`destination exists: ${mapping.destination}`);
    }
    return {
      mode: location.mode,
      sourceRoot,
      destinationRoot,
      mappings: mappings.map((item) => ({ ...item })),
      files,
      bytes,
      conflicts,
      unsafe,
      ignoredInstructions,
      canMigrate: conflicts.length === 0 && unsafe.length === 0,
    };
  }

  async execute(preview: PortableMigrationPreview): Promise<PortableMigrationExecution> {
    if (!preview.canMigrate) throw new Error('Migration preview contains conflicts or unsafe paths');
    const marker = join(dirname(preview.destinationRoot), `.${basename(preview.destinationRoot)}.migration.json`);
    const existingMarker = await readFile(marker, 'utf8')
      .then((value) => JSON.parse(value) as { stage: string; backup: string })
      .catch(() => null);
    const stage = existingMarker?.stage ?? join(dirname(preview.destinationRoot), `.${basename(preview.destinationRoot)}.stage-${randomUUID()}`);
    const backup =
      existingMarker?.backup ?? join(dirname(preview.sourceRoot), `${basename(preview.sourceRoot)}.backup-${new Date().toISOString().replaceAll(':', '-')}`);
    if (!existingMarker) {
      await mkdir(stage, { recursive: true, mode: 0o700 });
      await writeFile(marker, `${JSON.stringify({ stage, backup }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    }
    try {
      for (const mapping of preview.mappings) {
        if (mapping.ignored || mapping.redacted) continue;
        const source = join(preview.sourceRoot, mapping.source);
        const destination = join(stage, mapping.destination);
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        const expected = createHash('sha256')
          .update(await readFile(source))
          .digest('hex');
        const current = await readFile(destination)
          .then((bytes) => createHash('sha256').update(bytes).digest('hex'))
          .catch(() => null);
        if (current !== expected) await cp(source, destination, { force: true, preserveTimestamps: true });
      }
      if (
        !(await lstat(backup)
          .then(() => true)
          .catch(() => false))
      )
        await cp(preview.sourceRoot, backup, { recursive: true, preserveTimestamps: true });
      if (preview.mode === 'workspace') await rename(stage, preview.destinationRoot);
      else {
        for (const entry of await readdir(stage)) await rename(join(stage, entry), join(preview.destinationRoot, entry));
        await rm(stage, { recursive: true, force: true });
      }
      await rm(marker, { force: true });
      return { status: existingMarker ? 'resumed' : 'migrated', backupPath: backup, files: preview.files, bytes: preview.bytes };
    } catch (error) {
      throw new Error(`Portable migration is incomplete and can be resumed from ${marker}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
