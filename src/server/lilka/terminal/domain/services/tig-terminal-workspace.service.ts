import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ChangeScopeRepository } from '@/server/lilka/change-scopes/domain/repositories/change-scope.repository';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { TigCheckpointService } from '@/server/lilka/tig/domain/services/tig-checkpoint.service';
import { TigManifestDriverService } from '@/server/lilka/tig/domain/services/tig-manifest-driver.service';
import { TigReadinessService } from '@/server/lilka/tig/domain/services/tig-readiness.service';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';
import { TigSessionProvisioningService } from '@/server/lilka/tig/domain/services/tig-session-provisioning.service';
import { TigWorkspaceLayoutService } from '@/server/lilka/tig/domain/services/tig-workspace-layout.service';

export type PreparedTigTerminal = {
  terminalSessionId: string; projectId: string; tigRootId: string; scopeId: string;
  workspacePath: string; initialCwd: string; deniedReadPaths: string[];
};
type TerminalManifestState = {
  version: 1;
  projectId: string;
  rootId: string;
  terminalSessionId: string;
  bundlePath: string;
  repositoryRelativePaths: string[];
  baseTreeHash: string;
};
type RootManifestState = { version: 1; treeHash: string };

@Injectable()
export class TigTerminalWorkspaceService {
  private readonly manifestLocks = new Map<string, Promise<void>>();
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly roots: TigRootService,
    private readonly sessions: TigSessionProvisioningService,
    private readonly checkpoints: TigCheckpointService,
    private readonly manifests: TigManifestDriverService,
    private readonly layout: TigWorkspaceLayoutService,
    private readonly readiness: TigReadinessService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async prepare(input: { projectId?: string; cwd?: string; tigRootId?: string; initialRelativePath?: string }): Promise<PreparedTigTerminal | null> {
    const project = input.projectId
      ? await this.projects.findOneBy({ id: input.projectId })
      : input.cwd ? await this.projects.findOneBy({ localFolderPath: input.cwd }) : null;
    if (!project?.localFolderPath) return null;
    await this.readiness.assertReady();
    const root = input.tigRootId ? (await this.roots.status(input.tigRootId)).root : await this.roots.getActiveRoot(project.id);
    if (root.projectId !== project.id) throw new Error('A TIG Root não pertence ao projeto do Terminal.');
    const status = await this.roots.status(root.id);
    if (!status.members.length) throw new Error('A TIG Root não possui membros provisionados.');
    const terminalSessionId = randomUUID();
    const bundle = this.layout.terminalBundlePath(project.id, root.id, terminalSessionId);
    const primary = status.members.find((member) => member.repositoryRelativePath === '.') ?? status.members[0];
    const checkpoint = primary.currentCheckpointId ? await this.checkpoints.findById(primary.currentCheckpointId) : null;
    if (!checkpoint) throw new Error(`O membro TIG ${primary.repositoryId} não possui checkpoint.`);
    const scope = await this.moduleRef.get(ChangeScopeService, { strict: false }).createUserTerminalScope({
      terminalSessionId, projectId: project.id, tigRootId: root.id, repositoryPath: primary.repositoryPath,
      workspacePath: bundle, baseSha: checkpoint.checkpointCommitSha, gitHeadSha: checkpoint.gitHeadSha,
    });

    const repositoryPaths = status.members.map((member) => member.repositoryRelativePath).filter((path) => path !== '.');
    if (!status.members.some((member) => member.repositoryRelativePath === '.')) {
      const rootManifestPath = this.layout.rootCommonManifestPath(project.id, root.id);
      let rootManifest = await this.readJson<RootManifestState>(rootManifestPath);
      if (!rootManifest) {
        const initial = await this.manifests.capture(project.localFolderPath, repositoryPaths);
        await this.manifests.materialize(initial, this.layout.rootCommonFilesPath(project.id, root.id));
        rootManifest = { version: 1, treeHash: initial.treeHash };
        await this.writeJsonAtomic(rootManifestPath, rootManifest);
      }
      const manifest = await this.manifests.readManifest(rootManifest.treeHash);
      await this.manifests.materialize(manifest, bundle);
      await this.writeJsonAtomic(this.layout.terminalManifestPath(project.id, root.id, terminalSessionId), {
        version: 1, projectId: project.id, rootId: root.id, terminalSessionId, bundlePath: bundle,
        repositoryRelativePaths: repositoryPaths, baseTreeHash: manifest.treeHash,
      } satisfies TerminalManifestState);
    }
    for (const [index, member] of status.members.entries()) {
      const target = member.repositoryRelativePath === '.' ? bundle : join(bundle, member.repositoryRelativePath);
      await mkdir(dirname(target), { recursive: true });
      await this.sessions.provision({ projectId: project.id, rootId: root.id, scopeId: scope.id, repositoryId: member.repositoryId, workspacePath: target, primary: member.id === primary.id || index === 0 });
    }
    const requested = input.initialRelativePath?.replace(/^\/+/, '');
    const initialCwd = requested ? resolve(bundle, requested) : bundle;
    const withinBundle = relative(bundle, initialCwd);
    if (withinBundle.startsWith('..') || withinBundle.startsWith('/')) throw new Error('O caminho inicial do Terminal deve permanecer dentro do bundle TIG.');
    if (!(await lstat(initialCwd)).isDirectory()) throw new Error('O caminho inicial do Terminal não é um diretório materializado no bundle TIG.');
    const deniedReadPaths = (await readdir(project.localFolderPath))
      .filter((name) => name !== '.git')
      .map((name) => join(project.localFolderPath!, name));
    return { terminalSessionId, projectId: project.id, tigRootId: root.id, scopeId: scope.id, workspacePath: bundle, initialCwd, deniedReadPaths };
  }

  async checkpointAndIntegrate(scopeId: string, close = false): Promise<void> {
    try {
      const results = await this.sessions.captureScopeAndIntegrate(scopeId, `terminal:${scopeId}`);
      const scope = await this.moduleRef.get(ChangeScopeRepository, { strict: false }).findById(scopeId);
      const manifestConflicted = scope?.terminalSessionId ? await this.integrateCommonFiles(scope.terminalSessionId, scopeId) : false;
      const conflicted = manifestConflicted || results.some(({ result }) => result.conflicted);
      await this.moduleRef.get(ChangeScopeRepository, { strict: false }).update(scopeId, {
        status: conflicted ? ChangeScopeStatus.CONFLICTED : close ? ChangeScopeStatus.INTEGRATED : ChangeScopeStatus.ACTIVE,
        integratedAt: close && !conflicted ? new Date() : null,
        statusReason: conflicted ? 'Conflito ao integrar sessão de Terminal.' : null,
      });
    } catch (error) {
      await this.moduleRef.get(ChangeScopeRepository, { strict: false }).update(scopeId, { status: ChangeScopeStatus.FAILED, statusReason: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  private async integrateCommonFiles(terminalSessionId: string, scopeId: string): Promise<boolean> {
    const scope = await this.moduleRef.get(ChangeScopeRepository, { strict: false }).findById(scopeId);
    if (!scope?.projectId || !scope.tigRootId) return false;
    const statePath = this.layout.terminalManifestPath(scope.projectId, scope.tigRootId, terminalSessionId);
    const state = await this.readJson<TerminalManifestState>(statePath);
    if (!state) return false;
    const desired = await this.manifests.capture(state.bundlePath, state.repositoryRelativePaths);
    let conflicted = false;
    await this.withManifestLock(`${state.projectId}:${state.rootId}`, async () => {
      const rootStatePath = this.layout.rootCommonManifestPath(state.projectId, state.rootId);
      const rootState = await this.readJson<RootManifestState>(rootStatePath);
      if (!rootState) throw new Error('O manifest de arquivos comuns da TIG Root não está disponível.');
      const [base, current] = await Promise.all([
        this.manifests.readManifest(state.baseTreeHash),
        this.manifests.readManifest(rootState.treeHash),
      ]);
      const merged = await this.manifests.merge(base, current, desired);
      if (!merged.manifest) {
        conflicted = true;
        return;
      }
      await this.manifests.apply(merged.manifest, this.layout.rootCommonFilesPath(state.projectId, state.rootId), current);
      await this.writeJsonAtomic(rootStatePath, { version: 1, treeHash: merged.manifest.treeHash } satisfies RootManifestState);
      await this.writeJsonAtomic(statePath, { ...state, baseTreeHash: merged.manifest.treeHash });
    });
    return conflicted;
  }

  private async withManifestLock(key: string, action: () => Promise<void>): Promise<void> {
    const previous = this.manifestLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const queued = previous.then(() => current);
    this.manifestLocks.set(key, queued);
    await previous;
    try { await action(); } finally {
      release();
      if (this.manifestLocks.get(key) === queued) this.manifestLocks.delete(key);
    }
  }

  private async readJson<T>(path: string): Promise<T | null> {
    try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch { return null; }
  }

  private async writeJsonAtomic(path: string, value: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, JSON.stringify(value, null, 2));
    await rename(temporary, path);
  }
}
