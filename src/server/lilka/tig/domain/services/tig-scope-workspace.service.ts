import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TigManifestDriverService } from './tig-manifest-driver.service';
import { TigRootService } from './tig-root.service';
import { TigSessionProvisioningService } from './tig-session-provisioning.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

type RootManifestState = { version: 1; treeHash: string };

export type TigPreparedScopeWorkspace = {
  rootId: string;
  path: string;
  members: Array<{
    repositoryId: string; repositoryRelativePath: string; repositoryPath: string; workspacePath: string;
    checkpointId: string; checkpointCommitSha: string; gitHeadSha: string | null;
  }>;
};

@Injectable()
export class TigScopeWorkspaceService {
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly roots: TigRootService,
    private readonly sessions: TigSessionProvisioningService,
    private readonly manifests: TigManifestDriverService,
    private readonly layout: TigWorkspaceLayoutService,
  ) {}

  async prepare(input: { projectId: string; rootId?: string | null; scopeId: string }): Promise<TigPreparedScopeWorkspace | null> {
    const project = await this.projects.findOneBy({ id: input.projectId });
    if (!project?.localFolderPath) return null;
    const provisioned = await this.roots.ensureProjectMembers(input.projectId, input.rootId ?? undefined);
    if (!provisioned.members.length) return null;
    const bundle = this.layout.scopeBundlePath(input.projectId, provisioned.root.id, input.scopeId);
    const repositoryPaths = provisioned.members.map((member) => member.repositoryRelativePath).filter((path) => path !== '.');
    if (!provisioned.members.some((member) => member.repositoryRelativePath === '.')) {
      const manifestPath = this.layout.rootCommonManifestPath(input.projectId, provisioned.root.id);
      let state = await this.readJson<RootManifestState>(manifestPath);
      if (!state) {
        const initial = await this.manifests.capture(project.localFolderPath, repositoryPaths);
        await this.manifests.materialize(initial, this.layout.rootCommonFilesPath(input.projectId, provisioned.root.id));
        state = { version: 1, treeHash: initial.treeHash };
        await this.writeJsonAtomic(manifestPath, state);
      }
      await this.manifests.materialize(await this.manifests.readManifest(state.treeHash), bundle);
    }
    const members: TigPreparedScopeWorkspace['members'] = [];
    for (const [index, member] of provisioned.members.entries()) {
      const workspacePath = member.repositoryRelativePath === '.' ? bundle : join(bundle, member.repositoryRelativePath);
      await mkdir(dirname(workspacePath), { recursive: true });
      const session = await this.sessions.provision({ projectId: input.projectId, rootId: provisioned.root.id, scopeId: input.scopeId,
        repositoryId: member.repositoryId, workspacePath, primary: index === 0 });
      const checkpoint = session.baseCheckpointId ? await this.sessions.getCheckpoint(session.baseCheckpointId) : null;
      if (!checkpoint) throw new Error(`Sessão TIG ${session.id} não possui checkpoint-base.`);
      members.push({ repositoryId: member.repositoryId, repositoryRelativePath: member.repositoryRelativePath,
        repositoryPath: member.repositoryPath, workspacePath, checkpointId: checkpoint.id,
        checkpointCommitSha: checkpoint.checkpointCommitSha, gitHeadSha: checkpoint.gitHeadSha ?? null });
    }
    return { rootId: provisioned.root.id, path: bundle, members };
  }

  private async readJson<T>(path: string): Promise<T | null> {
    try { return JSON.parse(await readFile(path, 'utf8')) as T; } catch { return null; }
  }
  private async writeJsonAtomic(path: string, value: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, JSON.stringify(value));
    await rename(temporary, path);
  }
}
