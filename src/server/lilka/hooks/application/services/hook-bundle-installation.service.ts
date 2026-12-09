import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import {
  type DotAgentsHookBindingsDocument,
  type DotAgentsHookBundleDocument,
  type DotAgentsHookLockfileDocument,
  hookBundleDigest,
  parseHookBindingsYaml,
  parseHookLockfileYaml,
  parseHookYaml,
  serializeHookBindingsYaml,
  serializeHookBundleYaml,
  serializeHookLockfileYaml,
} from '@/server/shared/dotagents';
import { HookDotAgentsService } from './hook-dotagents.service';

export type HookBundleInstallInput = {
  projectId: string;
  manifest: DotAgentsHookBundleDocument;
  /** Hook and shared files relative to the bundle root (`hooks/audit.yaml`, `_shared/x.ts`). */
  files: Record<string, string>;
  /** Persisted agent that receives the binding; omitted binds the project scope. */
  agentName?: string;
  resolution?: 'compose' | 'override';
  source?: string;
};

export type HookBundleInstallResult = {
  path: string;
  digest: string;
  imported: number;
  diagnostics: Array<{ name: string; error: string }>;
};

/**
 * Installs a hook bundle from a marketplace/catalog package: writes the
 * manifest and its files under `.agents/hooks/packages/<name>/<version>`,
 * records it in the lockfile, binds it to an agent (or the project) and
 * materializes the hooks through the normal import.
 */
@Injectable()
export class HookBundleInstallationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly hooks: HookDotAgentsService,
  ) {}

  async install(input: HookBundleInstallInput): Promise<HookBundleInstallResult> {
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: input.projectId });
    if (!project) throw new BadRequestException('PROJECT_NOT_FOUND');
    // nestjs-doctor-ignore-next-line architecture/no-manual-instantiation
    const { root } = await new PortableRootResolver().resolveForProject(project);
    const hooksRoot = join(root, 'hooks');
    const bundle = input.manifest;

    for (const hook of bundle.hooks) {
      const yaml = input.files[hook.file];
      if (yaml === undefined) throw new BadRequestException(`HOOK_BUNDLE_FILE_NOT_FOUND:${hook.file}`);
      parseHookYaml(yaml);
    }

    const path = join('packages', bundle.name, bundle.version);
    const contents: Record<string, string> = { ...input.files, 'bundle.yaml': serializeHookBundleYaml(bundle) };
    for (const [name, content] of Object.entries(contents)) {
      if (!name || name.startsWith('/') || name.split('/').includes('..')) throw new BadRequestException(`HOOK_BUNDLE_PATH_INVALID:${name}`);
      await writeAtomically(join(hooksRoot, path, name), content);
    }
    const digest = hookBundleDigest(contents);
    await this.lock(hooksRoot, { name: bundle.name, version: bundle.version, digest, path, ...(input.source ? { source: input.source } : {}) });
    if (input.agentName) await this.bind(hooksRoot, input.agentName, bundle, input.resolution ?? 'compose');
    const imported = await this.hooks.importAll(input.projectId, { userOwnerId: project.ownerId ?? null });
    return { path, digest, imported: imported.imported, diagnostics: imported.diagnostics };
  }

  /** One locked version per bundle name: an upgrade replaces the previous entry. */
  private async lock(hooksRoot: string, entry: DotAgentsHookLockfileDocument['packages'][number]): Promise<void> {
    const path = join(hooksRoot, 'hooks.lock.yaml');
    const existing = await readFile(path, 'utf8').catch(() => null);
    const document: DotAgentsHookLockfileDocument = existing ? parseHookLockfileYaml(existing) : { schema: 1, packages: [] };
    await writeAtomically(path, serializeHookLockfileYaml({ schema: 1, packages: [...document.packages.filter((item) => item.name !== entry.name), entry] }));
  }

  private async bind(hooksRoot: string, agentName: string, bundle: DotAgentsHookBundleDocument, resolution: 'compose' | 'override'): Promise<void> {
    const path = join(hooksRoot, 'bindings.yaml');
    const existing = await readFile(path, 'utf8').catch(() => null);
    const document: DotAgentsHookBindingsDocument = existing ? parseHookBindingsYaml(existing) : { schema: 1 };
    const agents = { ...(document.agents ?? {}) };
    const scope = agents[agentName];
    agents[agentName] = {
      bundles: [...(scope?.bundles ?? []).filter((item) => item.name !== bundle.name), { name: bundle.name, version: bundle.version }],
      resolution: scope?.resolution ?? resolution,
    };
    await writeAtomically(path, serializeHookBindingsYaml({ ...document, agents }));
  }
}

async function writeAtomically(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
  await rename(temporary, path);
}
