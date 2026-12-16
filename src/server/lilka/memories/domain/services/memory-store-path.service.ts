import { lstatSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '../memory-runtime.types';

const MEMORY_BACKEND_DIRECTORY: Record<MemoryBackendKind, string> = {
  [MemoryBackendKind.OPERATIONAL]: 'ai-memory',
  [MemoryBackendKind.INVESTIGATIVE]: '',
};

function resolveConfiguredRoot(value: string | undefined, label: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (!isAbsolute(trimmed)) throw new Error(`${label} must be an absolute path`);
  return resolve(trimmed);
}

@Injectable()
export class MemoryStorePathService {
  private readonly userMemoryRoot: string;
  private readonly projectMemoryRoot: string | null;

  constructor(
    @Optional() @Inject('LILKA_MEMORY_USER_ROOT') userMemoryRoot?: string,
    @Optional() @Inject('LILKA_MEMORY_PROJECT_ROOT') projectMemoryRoot?: string,
  ) {
    const explicitUserRoot = resolveConfiguredRoot(userMemoryRoot ?? process.env.LILKA_MEMORY_USER_ROOT, 'LILKA_MEMORY_USER_ROOT');
    if (!explicitUserRoot && process.env.LILKA_AGENTS_HOME?.trim() && !isAbsolute(process.env.LILKA_AGENTS_HOME.trim())) {
      throw new Error('LILKA_AGENTS_HOME must be an absolute path');
    }
    this.userMemoryRoot = explicitUserRoot ?? join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.memoryDir);
    this.projectMemoryRoot = resolveConfiguredRoot(projectMemoryRoot ?? process.env.LILKA_MEMORY_PROJECT_ROOT, 'LILKA_MEMORY_PROJECT_ROOT');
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

    if (this.projectMemoryRoot) {
      return this.containedPath(this.projectMemoryRoot, input.scope.id, backendDirectory);
    }
    const portableBase = project.portableRoot?.trim() || join(projectRoot, '.agents');
    if (!isAbsolute(portableBase)) {
      throw new BadRequestException('Project memory requires an absolute portable root');
    }
    return this.containedPath(resolve(portableBase), DOTAGENTS_LAYOUT.memoryDir, backendDirectory);
  }

  resolvePortableWikiRoot(input: ResolveMemoryStoreInput): string | null {
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) return null;
    const project = input.project;
    if (!project || project.id !== input.scope.id) throw new BadRequestException('The active project does not match the requested memory scope');
    const rootValue = project.portableRoot?.trim() || (project.localFolderPath?.trim() ? join(project.localFolderPath, '.agents') : '');
    if (!rootValue || !isAbsolute(rootValue)) throw new BadRequestException('Project memory requires an absolute portable root');
    return this.containedPath(resolve(rootValue), DOTAGENTS_LAYOUT.memoryDir);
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
