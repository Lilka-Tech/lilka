import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DotAgentsMemoryScopeService } from '@/server/lilka/memories/domain/services/dotagents-memory-scope.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { HookEffect } from '@/server/shared/hooks';
import type { ActionExecutionResult } from '../runtime';

export type DotAgentsHookTransformInput = {
  /** Captured lifecycle event: identity and metadata, never the abort signal. */
  event: Record<string, unknown>;
  /** Action configuration from the YAML step (`transform.config`). */
  config: Record<string, unknown>;
  /** Snapshot of the runtime state accumulated by previous steps. */
  state: Record<string, unknown>;
};

export type DotAgentsHookTransformContext = {
  scope: 'user' | 'project' | 'subproject';
  /** `.agents` root that provided the transform. */
  root: string;
};

type TransformRun = (input: DotAgentsHookTransformInput, context: DotAgentsHookTransformContext) => unknown;

const SOURCE_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs'];

/**
 * Executes pure hook transforms authored as TypeScript in
 * `.agents/hooks/_shared/{slug}.ts` (or `{slug}/index.ts`). Later scopes win:
 * user, then project, then subproject. Transforms return the same
 * {@link ActionExecutionResult} the native ones do, so the runtime applies their
 * effects atomically under the event's allowed effect policy.
 *
 * This is the bridge half of the DotAgents hook model: YAML declares the graph,
 * TypeScript implements logic, and host capabilities remain in the runtime.
 */
@Injectable()
export class DotAgentsHookTransformRegistry {
  private readonly cache = new Map<string, { mtimeMs: number; run: TransformRun | null }>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly memoryScope?: DotAgentsMemoryScopeService,
  ) {}

  /** Runs the highest-precedence transform with this slug, or undefined when none is installed. */
  async execute(id: string, input: DotAgentsHookTransformInput): Promise<ActionExecutionResult | undefined> {
    const slug = id.replace(/^dotagents:/, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(slug) || slug.includes('..')) return undefined;
    const projectId = typeof input.event.projectId === 'string' ? input.event.projectId : '';
    let selected: { root: { scope: 'user' | 'project' | 'subproject'; root: string }; run: TransformRun } | undefined;
    for (const root of await this.roots(projectId)) {
      const run = await this.load(join(root.root, 'hooks', '_shared'), slug);
      if (run) selected = { root, run };
    }
    if (!selected) return undefined;
    const output = await selected.run(input, { scope: selected.root.scope, root: selected.root.root });
    return normalizeTransformOutput(output);
  }

  /** Slugs available across the scopes of a project, highest precedence last. */
  async list(projectId: string): Promise<string[]> {
    const slugs = new Map<string, string>();
    for (const root of await this.roots(projectId)) {
      for (const slug of await this.slugs(join(root.root, 'hooks', '_shared'))) slugs.set(slug, root.scope);
    }
    return [...slugs.keys()].sort();
  }

  /** User, project and subproject roots; reversed so the highest precedence is applied last. */
  private async roots(projectId: string): Promise<Array<{ scope: 'user' | 'project' | 'subproject'; root: string }>> {
    if (!projectId) return [];
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
    if (!project || !this.memoryScope) return [];
    return [...(await this.memoryScope.rootsForProject(project))].reverse();
  }

  private async load(directory: string, slug: string): Promise<TransformRun | null> {
    const path = await this.sourcePath(directory, slug);
    if (!path) return null;
    const { mtimeMs } = await stat(path).catch(() => ({ mtimeMs: 0 }));
    const cached = this.cache.get(path);
    if (cached && cached.mtimeMs === mtimeMs) return cached.run;
    const module = (await import(`${pathToFileURL(path).href}?v=${Math.round(mtimeMs)}`)) as { default?: unknown; execute?: unknown };
    const run = typeof module.default === 'function' ? module.default : typeof module.execute === 'function' ? module.execute : null;
    this.cache.set(path, { mtimeMs, run: run as TransformRun | null });
    return run as TransformRun | null;
  }

  private async sourcePath(directory: string, slug: string): Promise<string | null> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const extension of SOURCE_EXTENSIONS) {
      const file = entries.find((entry) => entry.isFile() && entry.name === `${slug}${extension}`);
      if (file) return join(directory, file.name);
    }
    const folder = entries.find((entry) => entry.isDirectory() && entry.name === slug);
    if (!folder) return null;
    for (const extension of SOURCE_EXTENSIONS) {
      const index = await stat(join(directory, slug, `index${extension}`)).catch(() => null);
      if (index?.isFile()) return join(directory, slug, `index${extension}`);
    }
    return null;
  }

  private async slugs(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
    const slugs = new Set<string>();
    for (const entry of entries) {
      if (entry.isFile()) {
        const extension = SOURCE_EXTENSIONS.find((candidate) => entry.name.endsWith(candidate));
        if (extension) slugs.add(entry.name.slice(0, -extension.length));
      } else if (entry.isDirectory() && (await stat(join(directory, entry.name, 'index.ts')).catch(() => null))?.isFile()) {
        slugs.add(entry.name);
      }
    }
    return [...slugs];
  }
}

/** Keeps only the runtime fields a transform may declare; effects are validated by the coordinator. */
function normalizeTransformOutput(output: unknown): ActionExecutionResult {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return {};
  const value = output as Record<string, unknown>;
  const effects = Array.isArray(value.effects) ? (value.effects as HookEffect[]) : undefined;
  return {
    ...(effects ? { effects } : {}),
    ...(value.metadata && typeof value.metadata === 'object' && !Array.isArray(value.metadata)
      ? { metadata: value.metadata as ActionExecutionResult['metadata'] }
      : {}),
    ...(value.identity && typeof value.identity === 'object' && !Array.isArray(value.identity)
      ? { identity: value.identity as ActionExecutionResult['identity'] }
      : {}),
  };
}
