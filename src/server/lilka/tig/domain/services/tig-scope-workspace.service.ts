import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { TigRootService } from './tig-root.service';
import { TigSessionProvisioningService } from './tig-session-provisioning.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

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
    private readonly layout: TigWorkspaceLayoutService,
  ) {}

  async prepare(input: { projectId: string; rootId?: string | null; scopeId: string }): Promise<TigPreparedScopeWorkspace | null> {
    const project = await this.projects.findOneBy({ id: input.projectId });
    if (!project?.localFolderPath) return null;
    const provisioned = await this.roots.ensureProjectMembers(input.projectId, input.rootId ?? undefined);
    if (!provisioned.members.length) return null;
    const bundle = this.layout.scopeBundlePath(input.projectId, provisioned.root.id, input.scopeId);
    const ordered = [...provisioned.members].sort((a, b) => Number(b.driver === 'manifest') - Number(a.driver === 'manifest'));
    const primaryMember = provisioned.members.find((member) => member.driver === 'git') ?? provisioned.members[0];
    const members: TigPreparedScopeWorkspace['members'] = [];
    for (const member of ordered) {
      const workspacePath = member.repositoryRelativePath === '.' ? bundle : join(bundle, member.repositoryRelativePath);
      await mkdir(dirname(workspacePath), { recursive: true });
      const session = await this.sessions.provision({ projectId: input.projectId, rootId: provisioned.root.id, scopeId: input.scopeId,
        repositoryId: member.repositoryId, workspacePath, primary: member.id === primaryMember.id });
      const checkpoint = session.baseCheckpointId ? await this.sessions.getCheckpoint(session.baseCheckpointId) : null;
      if (!checkpoint) throw new Error(`Sessão TIG ${session.id} não possui checkpoint-base.`);
      members.push({ repositoryId: member.repositoryId, repositoryRelativePath: member.repositoryRelativePath,
        repositoryPath: member.repositoryPath, workspacePath, checkpointId: checkpoint.id,
        checkpointCommitSha: checkpoint.checkpointCommitSha, gitHeadSha: checkpoint.gitHeadSha ?? null });
    }
    members.sort((a, b) => Number(b.repositoryId === primaryMember.repositoryId) - Number(a.repositoryId === primaryMember.repositoryId));
    return { rootId: provisioned.root.id, path: bundle, members };
  }
}
