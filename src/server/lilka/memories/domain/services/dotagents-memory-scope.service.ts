import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  DOTAGENTS_DEFAULT_COMMUNICATION_PRECEDENCE,
  DOTAGENTS_DEFAULT_TECHNICAL_PRECEDENCE,
  type DotAgentsMemoryScope,
  type MemoryPolicyConfig,
  MemoryPolicyConfigSchema,
  parseMemoryPolicyConfig,
  serializeMemoryPolicyConfig,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { migrateDotAgentsPluralDirs } from '@/server/shared/dotagents/dotagents-plural-migration';
import { DOTAGENTS_DIR, DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

export interface DotAgentsMemoryRoot {
  scope: DotAgentsMemoryScope;
  root: string;
}

export interface DotAgentsMemorySource {
  scope: DotAgentsMemoryScope;
  path: string;
  exists: boolean;
}

export interface EffectiveMemoryPolicy {
  config: MemoryPolicyConfig;
  sources: DotAgentsMemorySource[];
}

/** Resolves the user, project and subproject `.agents` roots and their declarative memory policy. */
@Injectable()
export class DotAgentsMemoryScopeService {
  userRoot(): string {
    return resolveDotAgentsUserRoot();
  }

  /** Technical precedence: subproject, project, user. */
  async rootsForProject(project: Pick<ProjectEntity, 'localFolderPath' | 'harnessRepositoryPath' | 'subprojects'>): Promise<DotAgentsMemoryRoot[]> {
    const roots: DotAgentsMemoryRoot[] = [];
    const workspace = project.localFolderPath?.trim();
    if (workspace) {
      // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
      const resolved = await new PortableRootResolver().resolveForProject(project);
      if (isAbsolute(workspace)) {
        for (const subproject of project.subprojects ?? []) {
          const candidate = resolve(workspace, subproject.path);
          const relativePath = relative(resolve(workspace), candidate);
          if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) continue;
          roots.push({ scope: 'subproject', root: join(candidate, DOTAGENTS_DIR) });
        }
      }
      roots.push({ scope: 'project', root: resolved.root });
    }
    roots.push({ scope: 'user', root: this.userRoot() });
    return roots;
  }

  orderFor(roots: DotAgentsMemoryRoot[], precedence: readonly DotAgentsMemoryScope[] = DOTAGENTS_DEFAULT_TECHNICAL_PRECEDENCE): DotAgentsMemoryRoot[] {
    const byScope = new Map(roots.map((root) => [root.scope, root]));
    const ordered = precedence.map((scope) => byScope.get(scope)).filter((root): root is DotAgentsMemoryRoot => Boolean(root));
    for (const root of roots) if (!ordered.includes(root)) ordered.push(root);
    return ordered;
  }

  /**
   * Effective policy: lower-precedence files are applied first, so the highest
   * precedence scope wins field by field (technical: subproject > project > user).
   */
  async effectivePolicy(roots: DotAgentsMemoryRoot[]): Promise<EffectiveMemoryPolicy> {
    const ordered = this.orderFor(roots);
    const sources: DotAgentsMemorySource[] = [];
    let merged: Record<string, unknown> = {};
    for (const entry of [...ordered].reverse()) {
      await migrateDotAgentsPluralDirs(entry.root);
      const path = join(entry.root, DOTAGENTS_LAYOUT.memoryConfigFile);
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      sources.push({ scope: entry.scope, path, exists: source !== null });
      if (source === null) continue;
      merged = deepMerge(merged, parseMemoryPolicyConfig(source) as Record<string, unknown>);
    }
    return { config: MemoryPolicyConfigSchema.parse(merged), sources };
  }

  async readPolicy(scopeRoot: string): Promise<MemoryPolicyConfig> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const source = await readFile(join(scopeRoot, DOTAGENTS_LAYOUT.memoryConfigFile), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return parseMemoryPolicyConfig(source);
  }

  async writePolicy(scopeRoot: string, config: MemoryPolicyConfig): Promise<string> {
    await migrateDotAgentsPluralDirs(scopeRoot);
    const path = join(scopeRoot, DOTAGENTS_LAYOUT.memoryConfigFile);
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, serializeMemoryPolicyConfig(config), 'utf8');
    await rename(temporary, path);
    return path;
  }

  /** Communication precedence (user > project > subproject) for agents.md style rules. */
  communicationOrder(roots: DotAgentsMemoryRoot[]): DotAgentsMemoryRoot[] {
    return this.orderFor(roots, DOTAGENTS_DEFAULT_COMMUNICATION_PRECEDENCE);
  }
}

function deepMerge(base: Record<string, unknown>, override: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const previous = result[key];
    if (isPlainObject(previous) && isPlainObject(value)) result[key] = deepMerge(previous, value);
    else result[key] = value;
  }
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
