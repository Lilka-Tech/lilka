import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  LEGACY_HARNESS_DIRECTORY,
  PORTABLE_ROOT_FORMAT_VERSION,
  PORTABLE_WORKSPACE_DIRECTORY,
  type PortableProjectLocation,
  type ResolvedPortableRoot,
} from './portable-root.types';

async function existingCanonicalPath(path: string): Promise<string> {
  const absolute = resolve(path);
  let candidate = absolute;
  const suffix: string[] = [];
  while (true) {
    try {
      const canonical = await realpath(candidate);
      return resolve(canonical, ...suffix.reverse());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = dirname(candidate);
      if (parent === candidate) throw new Error(`Portable root has no existing ancestor: ${absolute}`);
      suffix.push(candidate.slice(parent.length + 1));
      candidate = parent;
    }
  }
}

function isFilesystemRoot(path: string): boolean {
  return dirname(path) === path;
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

@Injectable()
export class PortableRootResolver {
  async resolveForProject(project: PortableProjectLocation): Promise<ResolvedPortableRoot> {
    const workspaceInput = project.localFolderPath?.trim();
    if (!workspaceInput) throw new Error('The project has no configured local workspace');
    const projectRoot = await existingCanonicalPath(workspaceInput);
    if (isFilesystemRoot(projectRoot)) throw new Error('The filesystem root cannot be a project workspace');

    const dedicatedInput = project.harnessRepositoryPath?.trim();
    const mode = dedicatedInput ? 'dedicated' : 'workspace';
    const requestedRoot = dedicatedInput ? resolve(dedicatedInput) : join(projectRoot, PORTABLE_WORKSPACE_DIRECTORY);
    const root = await existingCanonicalPath(requestedRoot);
    if (isFilesystemRoot(root)) throw new Error('The filesystem root cannot be a portable root');
    const existing = await lstat(requestedRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existing?.isSymbolicLink()) throw new Error('The portable root cannot be a symbolic link');
    if (mode === 'dedicated' && (root === projectRoot || isInside(projectRoot, root)))
      throw new Error('A dedicated Harness repository must be outside the project workspace');

    const legacyRoot = mode === 'workspace' ? join(projectRoot, LEGACY_HARNESS_DIRECTORY) : root;
    // A dedicated repository root exists even before it contains a Harness.
    // Only the legacy manifest identifies a legacy writable authority.
    const legacyProbe = mode === 'workspace' ? legacyRoot : join(legacyRoot, 'manifest.yaml');
    const legacyExists = await lstat(legacyProbe)
      .then(() => true)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
    const manifestExists = await lstat(join(root, 'lilka.json'))
      .then(() => true)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
    const migrationIncomplete = manifestExists
      ? await readFile(join(root, 'lilka.json'), 'utf8')
          .then((source) => Boolean((JSON.parse(source) as { migration?: { incomplete?: boolean } }).migration?.incomplete))
          .catch(() => true)
      : false;
    return {
      mode,
      root,
      projectRoot,
      repositoryRoot: mode === 'dedicated' ? root : projectRoot,
      ownershipBoundary: root,
      legacyRoot: legacyExists ? legacyRoot : null,
      formatVersion: PORTABLE_ROOT_FORMAT_VERSION,
      migrationState: migrationIncomplete ? 'incomplete' : manifestExists ? 'migrated' : legacyExists ? 'required' : 'not-required',
    };
  }
}
