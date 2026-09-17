import { lstatSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';

const MEMORY_BACKEND_DIRECTORY: Record<MemoryBackendKind, string> = {
  [MemoryBackendKind.OPERATIONAL]: 'ai-memory',
  [MemoryBackendKind.INVESTIGATIVE]: 'mempalace',
};

@Injectable()
export class MemoryStorePathService {
  private readonly userMemoryRoot: string;
  private readonly projectMemoryRoot: string;

  constructor(
    @Optional() @Inject('LILKA_MEMORY_USER_ROOT') userMemoryRoot = process.env.LILKA_MEMORY_USER_ROOT?.trim() ||
      join(resolveLilkaDataDirectory(), 'memory', 'users'),
    @Optional() @Inject('LILKA_MEMORY_PROJECT_ROOT') projectMemoryRoot = process.env.LILKA_MEMORY_PROJECT_ROOT?.trim() ||
      join(resolveLilkaDataDirectory(), 'memory', 'projects'),
  ) {
    this.userMemoryRoot = resolve(userMemoryRoot);
    this.projectMemoryRoot = resolve(projectMemoryRoot);
  }

  resolveDataDir(input: ResolveMemoryStoreInput): string {
    const backendDirectory = MEMORY_BACKEND_DIRECTORY[input.backend];
    if (!backendDirectory) throw new BadRequestException(`Unsupported memory backend: ${String(input.backend)}`);

    if (input.scope.type === MemoryStoreScopeType.USER) {
      return this.containedPath(this.userMemoryRoot, input.scope.id, backendDirectory);
    }

    const project = input.project;
    if (!project || project.id !== input.scope.id) {
      throw new BadRequestException('The active project does not match the requested memory scope');
    }
    const projectRoot = project.localFolderPath?.trim();
    if (!projectRoot || !isAbsolute(projectRoot)) {
      throw new BadRequestException('Project memory requires an absolute configured local folder');
    }

    return this.containedPath(this.projectMemoryRoot, input.scope.id, backendDirectory);
  }

  resolvePortableWikiRoot(input: ResolveMemoryStoreInput): string | null {
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) return null;
    const project = input.project;
    if (!project || project.id !== input.scope.id) throw new BadRequestException('The active project does not match the requested memory scope');
    const rootValue = project.portableRoot?.trim() || (project.localFolderPath?.trim() ? join(project.localFolderPath, '.agents') : '');
    if (!rootValue || !isAbsolute(rootValue)) throw new BadRequestException('Project memory requires an absolute portable root');
    return this.containedPath(resolve(rootValue), 'memories');
  }

  resolveInvestigativePortableRoot(input: ResolveMemoryStoreInput): string | null {
    const wiki = this.resolvePortableWikiRoot(input);
    return wiki ? this.containedPath(wiki, 'investigative') : null;
  }

  processKey(input: Pick<ResolveMemoryStoreInput, 'backend' | 'scope'>): string {
    return `${input.backend}:${input.scope.type}:${input.scope.id}`;
  }

  private containedPath(root: string, ...parts: string[]): string {
    const target = resolve(root, ...parts);
    const pathFromRoot = relative(root, target);
    if (!pathFromRoot || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot)) {
      throw new BadRequestException('Resolved memory path escapes or aliases its scope root');
    }
    let current = root;
    for (const segment of ['', ...pathFromRoot.split(sep)]) {
      current = segment ? join(current, segment) : current;
      try {
        if (lstatSync(current).isSymbolicLink()) {
          throw new BadRequestException('Memory store path contains a symbolic link');
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
        throw error;
      }
    }
    return target;
  }
}
